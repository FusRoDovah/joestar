import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { arbeitsagentur } from "@/lib/sources/arbeitsagentur";
import { jooble } from "@/lib/sources/jooble";
import { careerjet } from "@/lib/sources/careerjet";
import { adzuna } from "@/lib/sources/adzuna";
import { arbeitnow, matchesKeywords, resetArbeitnowFeed } from "@/lib/sources/arbeitnow";
import { himalayas } from "@/lib/sources/himalayas";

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

  it("asks for home office jobs when remote only", async () => {
    const fetch = mockFetch({ ergebnisliste: [{ referenznummer: "r1", stellenangebotsTitel: "Koch" }] });
    const { jobs } = await arbeitsagentur.search({ ...query, remote: true }, ctx, signal);
    expect(fetch.mock.calls[0][0]).toContain("arbeitszeit=ho");
    expect(jobs[0].remote).toBe(true);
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

describe("arbeitnow", () => {
  const feedJob = (over: Record<string, unknown>) => ({
    slug: "s",
    title: "Koch (m/w/d)",
    company_name: "Adler",
    location: "München",
    remote: false,
    url: "https://www.arbeitnow.com/jobs/s",
    tags: [],
    job_types: [],
    created_at: 1797168649,
    description: "<p>Gute Küche</p>",
    ...over,
  });

  beforeEach(() => resetArbeitnowFeed());

  it("loads the feed once and filters by words and place", async () => {
    const fetch = vi.fn(async (url: unknown) => {
      const page = new URL(String(url)).searchParams.get("page");
      const data =
        page === "1"
          ? [
              feedJob({ slug: "a" }),
              feedJob({ slug: "b", location: "Hamburg" }),
              feedJob({ slug: "c", location: "Berlin", remote: true }),
              feedJob({ slug: "d", title: "Backend Developer" }),
            ]
          : [];
      return new Response(JSON.stringify({ data }));
    });
    vi.stubGlobal("fetch", fetch);
    const { jobs, total } = await arbeitnow.search(query, ctx, signal);
    expect(jobs.map((j) => j.id)).toEqual(["arbeitnow-a", "arbeitnow-c"]);
    expect(total).toBe(2);
    expect(jobs[0]).toMatchObject({ company: "Adler", location: "München", snippet: "Gute Küche", url: "https://www.arbeitnow.com/jobs/s" });
    expect(jobs[1].remote).toBe(true);
    const calls = fetch.mock.calls.length;
    await arbeitnow.search({ keywords: "developer", location: "" }, ctx, signal);
    expect(fetch.mock.calls.length).toBe(calls);
  });

  it("keeps only remote jobs when remote only", async () => {
    mockFetch({ data: [feedJob({ slug: "a" }), feedJob({ slug: "c", location: "Berlin", remote: true })] });
    const { jobs } = await arbeitnow.search({ ...query, remote: true }, ctx, signal);
    expect(jobs.map((j) => j.id)).toEqual(["arbeitnow-c"]);
  });

  it("fails when the first page fails", async () => {
    mockFetch({}, 503);
    await expect(arbeitnow.search(query, ctx, signal)).rejects.toThrow("HTTP 503");
  });

  it("matches every word", () => {
    const job = feedJob({ tags: ["Gastronomie"] }) as never;
    expect(matchesKeywords(job, "koch gastronomie")).toBe(true);
    expect(matchesKeywords(job, "koch pflege")).toBe(false);
  });
});

describe("himalayas", () => {
  it("asks for jobs open to Germany and uses the application link", async () => {
    vi.stubEnv("HIMALAYAS_API_KEY", "hk");
    const fetch = mockFetch({
      totalCount: 40,
      jobs: [
        {
          guid: "https://himalayas.app/companies/x/jobs/y",
          title: "Remote Engineer",
          companyName: "X",
          minSalary: 60000,
          maxSalary: 80000,
          currency: "EUR",
          salaryPeriod: "annual",
          locationRestrictions: [],
          pubDate: 1797168649,
          applicationLink: "https://himalayas.app/companies/x/jobs/y?utm_source=api",
        },
      ],
    });
    const { jobs, total } = await himalayas.search({ keywords: "engineer", location: "Berlin", page: 2 }, ctx, signal);
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("country=DE");
    expect(url).toContain("q=engineer");
    expect(url).toContain("page=2");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer hk");
    expect(total).toBe(40);
    expect(jobs[0]).toMatchObject({
      url: "https://himalayas.app/companies/x/jobs/y?utm_source=api",
      location: "Remote (Worldwide)",
      salary: "60.000 – 80.000 €/year",
      remote: true,
    });
  });

  it("sends no key header without a key", async () => {
    const fetch = mockFetch({ jobs: [] });
    await himalayas.search(query, ctx, signal);
    const [, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });
});

describe("native filters", () => {
  it("arbeitsagentur sends date, hours and no temp agencies", async () => {
    const fetch = mockFetch({ ergebnisliste: [{ referenznummer: "r", stellenangebotsTitel: "Koch", gehaltsspanneVon: 3000, gehaltsspanneBis: 3500 }] });
    const { jobs } = await arbeitsagentur.search({ ...query, maxAgeDays: 7, hours: "part", exclude: ["zeitarbeit"] }, ctx, signal);
    const url = String(fetch.mock.calls[0][0]);
    expect(url).toContain("veroeffentlichtseit=7");
    expect(url).toContain("arbeitszeit=tz");
    expect(url).toContain("zeitarbeit=false");
    expect(jobs[0]).toMatchObject({ hours: "part", salaryYearly: { min: 36000, max: 42000 } });
  });

  it("arbeitsagentur keeps home office when remote and checks hours itself", async () => {
    const fetch = mockFetch({ ergebnisliste: [{ referenznummer: "r", stellenangebotsTitel: "Koch" }] });
    const { jobs } = await arbeitsagentur.search({ ...query, remote: true, hours: "full" }, ctx, signal);
    expect(String(fetch.mock.calls[0][0])).toContain("arbeitszeit=ho");
    expect(jobs[0].hours).toBeUndefined();
  });

  it("adzuna sends all filters and keeps ads without a salary", async () => {
    const fetch = mockFetch({ results: [{ id: "1", title: "Koch", redirect_url: "https://a", contract_time: "part_time", salary_min: 30000 }] });
    const { jobs } = await adzuna.search({ ...query, minSalary: 40000, maxAgeDays: 30, hours: "full", exclude: ["zeitarbeit", "leiharbeit"] }, ctx, signal);
    const url = new URL(String(fetch.mock.calls[0][0]));
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      salary_min: "40000",
      salary_include_unknown: "1",
      max_days_old: "30",
      full_time: "1",
      what_exclude: "zeitarbeit leiharbeit",
    });
    expect(jobs[0]).toMatchObject({ hours: "part", salaryYearly: { min: 30000, max: 30000 } });
  });

  it("careerjet sends work hours and reads the salary fields", async () => {
    const fetch = mockFetch({
      type: "JOBS",
      jobs: [{ url: "https://c", title: "Koch", salary: "2.500 €", salary_min: 2500, salary_max: 3000, salary_type: "M", salary_currency_code: "EUR" }],
    });
    const { jobs } = await careerjet.search({ ...query, hours: "full" }, ctx, signal);
    expect(String(fetch.mock.calls[0][0])).toContain("work_hours=f");
    expect(jobs[0]).toMatchObject({ hours: "full", salaryYearly: { min: 30000, max: 36000 } });
  });

  it("jooble reads hours and salary from text", async () => {
    mockFetch({ jobs: [{ id: 1, link: "https://j", title: "Koch", type: "Teilzeit", salary: "14 € pro Stunde" }] });
    const { jobs } = await jooble.search(query, ctx, signal);
    expect(jobs[0]).toMatchObject({ hours: "part", salaryYearly: { min: 29120, max: 29120 } });
  });

  it("himalayas sends the employment type and only compares euro salaries", async () => {
    const fetch = mockFetch({
      jobs: [
        { guid: "a", applicationLink: "https://h/a", employmentType: "Full Time", minSalary: 60000, maxSalary: 70000, currency: "EUR" },
        { guid: "b", applicationLink: "https://h/b", employmentType: "Full Time", minSalary: 90000, currency: "USD" },
      ],
    });
    const { jobs } = await himalayas.search({ ...query, hours: "full" }, ctx, signal);
    expect(new URL(String(fetch.mock.calls[0][0])).searchParams.get("employment_type")).toBe("Full Time");
    expect(jobs[0]).toMatchObject({ hours: "full", salaryYearly: { min: 60000, max: 70000 } });
    expect(jobs[1].salaryYearly).toBeUndefined();
  });

  it("arbeitnow filters before cutting pages", async () => {
    resetArbeitnowFeed();
    mockFetch({
      data: [
        { slug: "a", title: "Koch", company_name: "A", location: "München", url: "https://an/a", job_types: ["Full Time"], created_at: 1797168649 },
        { slug: "b", title: "Koch", company_name: "B", location: "München", url: "https://an/b", job_types: ["Part Time"], created_at: 1797168649 },
      ],
    });
    const { jobs, total } = await arbeitnow.search({ ...query, hours: "part" }, ctx, signal);
    expect(jobs.map((j) => j.id)).toEqual(["arbeitnow-b"]);
    expect(total).toBe(1);
  });
});
