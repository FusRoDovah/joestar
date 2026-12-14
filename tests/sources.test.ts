import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { arbeitsagentur } from "@/lib/sources/arbeitsagentur";
import { jooble } from "@/lib/sources/jooble";
import { careerjet } from "@/lib/sources/careerjet";
import { adzuna } from "@/lib/sources/adzuna";

const ctx = { userIp: "203.0.113.7", userAgent: "test-agent" };
const query = { keywords: "Koch", location: "München", radius: 25 };
const signal = new AbortController().signal;

function mockFetch(body: unknown, status = 200) {
  const fn = vi.fn(async (..._args: unknown[]) => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

beforeEach(() => {
  vi.stubEnv("JOOBLE_API_KEY", "jk");
  vi.stubEnv("CAREERJET_API_KEY", "ck");
  vi.stubEnv("ADZUNA_APP_ID", "aid");
  vi.stubEnv("ADZUNA_APP_KEY", "akey");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("arbeitsagentur", () => {
  it("reads the v6 answer shape", async () => {
    mockFetch({
      maxErgebnisse: 2,
      ergebnisliste: [
        {
          referenznummer: "10001-2-S",
          stellenangebotsTitel: "Koch (m/w/d)",
          firma: "Hotel Adler",
          stellenlokationen: [{ adresse: { ort: "München" } }, { adresse: { ort: "Augsburg" } }],
          datumErsteVeroeffentlichung: "2026-12-10",
          gehaltsspanneVon: 36000,
          gehaltsspanneBis: 42000,
        },
        { referenznummer: "10001-3-S", stellenangebotsTitel: "Koch", externeURL: "https://other.example/job" },
      ],
    });
    const { jobs, total } = await arbeitsagentur.search(query, ctx, signal);
    expect(total).toBe(2);
    expect(jobs[0]).toMatchObject({
      title: "Koch (m/w/d)",
      company: "Hotel Adler",
      location: "München / Augsburg",
      salary: "36.000 € – 42.000 €",
      published: "2026-12-10",
      url: "https://www.arbeitsagentur.de/jobsuche/jobdetail/10001-2-S",
    });
    expect(jobs[1].url).toBe("https://other.example/job");
  });

  it("returns no jobs when the list is missing", async () => {
    mockFetch({ maxErgebnisse: 0 });
    const { jobs } = await arbeitsagentur.search(query, ctx, signal);
    expect(jobs).toEqual([]);
  });

  it("maps results and links to the BA detail page", async () => {
    const fetch = mockFetch({
      maxErgebnisse: "120",
      stellenangebote: [
        { refnr: "10000-1-S", titel: "Koch (m/w/d)", arbeitgeber: "Adler", aktuelleVeroeffentlichungsdatum: "2026-12-01", arbeitsort: { plz: "80331", ort: "München" } },
      ],
    });
    const { jobs, total } = await arbeitsagentur.search(query, ctx, signal);
    expect(total).toBe(120);
    expect(jobs[0]).toMatchObject({
      title: "Koch (m/w/d)",
      company: "Adler",
      location: "80331 München",
      published: "2026-12-01",
      url: "https://www.arbeitsagentur.de/jobsuche/jobdetail/10000-1-S",
    });
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("was=Koch");
    expect(url).toContain("umkreis=25");
    expect((init.headers as Record<string, string>)["X-API-Key"]).toBe("jobboerse-jobsuche");
  });

  it("falls back to the older path when v6 fails", async () => {
    const fn = vi
      .fn()
      .mockResolvedValueOnce(new Response("nope", { status: 404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ stellenangebote: [{ refnr: "r", beruf: "Koch" }] })));
    vi.stubGlobal("fetch", fn);
    const { jobs } = await arbeitsagentur.search(query, ctx, signal);
    expect(fn.mock.calls[1][0]).toContain("/pc/v4/app/jobs");
    expect(jobs[0].title).toBe("Koch");
  });
});

describe("jooble", () => {
  it("posts to the German host and strips HTML", async () => {
    const fetch = mockFetch({ totalCount: 3, jobs: [{ id: 5, title: "<b>Koch</b>", snippet: "Gute&nbsp;Küche", link: "https://j/5", updated: "2026-12-02T10:00:00" }] });
    const { jobs } = await jooble.search(query, ctx, signal);
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://de.jooble.org/api/jk");
    expect(JSON.parse(init.body as string)).toMatchObject({ keywords: "Koch", location: "München", radius: "26" });
    expect(jobs[0]).toMatchObject({ title: "Koch", snippet: "Gute Küche", published: "2026-12-02" });
  });

  it("is skipped without a key", () => {
    vi.stubEnv("JOOBLE_API_KEY", "");
    expect(jooble.unavailable()).toMatch(/JOOBLE_API_KEY/);
  });
});

describe("careerjet", () => {
  it("sends basic auth and the user's IP and agent", async () => {
    const fetch = mockFetch({ type: "JOBS", hits: 1, jobs: [{ title: "Koch", url: "https://c/1", locations: "München" }] });
    const { jobs } = await careerjet.search(query, ctx, signal);
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("user_ip=203.0.113.7");
    expect(url).toContain("user_agent=test-agent");
    expect(url).toContain("locale_code=de_DE");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from("ck:").toString("base64")}`);
    expect(jobs[0].location).toBe("München");
  });

  it("reports an ambiguous location as an error", async () => {
    mockFetch({ type: "LOCATIONS", message: "Several locations match" });
    await expect(careerjet.search(query, ctx, signal)).rejects.toThrow("Several locations match");
  });
});

describe("adzuna", () => {
  it("queries the German index and formats the salary", async () => {
    const fetch = mockFetch({ count: 1, results: [{ id: "9", title: "Koch", redirect_url: "https://a/9", salary_min: 36000, salary_max: 42000 }] });
    const { jobs } = await adzuna.search(query, ctx, signal);
    expect(fetch.mock.calls[0][0]).toContain("/jobs/de/search/1?");
    expect(jobs[0].salary).toBe("36.000 € – 42.000 €");
  });
});
