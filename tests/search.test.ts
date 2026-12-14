import { describe, expect, it } from "vitest";
import { searchAll } from "@/lib/search";
import type { Source } from "@/lib/types";

const ctx = { userIp: "127.0.0.1", userAgent: "t" };

const fake = (id: Source["id"], impl: Partial<Source>): Source => ({
  id,
  label: id,
  unavailable: () => undefined,
  search: async () => ({ jobs: [] }),
  ...impl,
});

describe("searchAll", () => {
  it("returns other sources' results when one fails or is skipped", async () => {
    const res = await searchAll({ keywords: "a", location: "" }, ctx, "relevance", [
      fake("jooble", { search: async () => ({ jobs: [{ id: "1", title: "A", url: "u", source: "jooble" }], total: 1 }) }),
      fake("careerjet", { search: async () => { throw new Error("HTTP 500"); } }),
      fake("adzuna", { unavailable: () => "no key" }),
    ]);
    expect(res.jobs).toHaveLength(1);
    expect(res.sources.find((s) => s.source === "careerjet")?.error).toBe("HTTP 500");
    expect(res.sources.find((s) => s.source === "adzuna")?.skipped).toBe("no key");
  });

  it("caches a source's answer for the same query", async () => {
    let calls = 0;
    const src = fake("arbeitsagentur", { search: async () => (calls++, { jobs: [] }) });
    await searchAll({ keywords: "cache-test", location: "X" }, ctx, "relevance", [src]);
    await searchAll({ keywords: "Cache-Test", location: "x" }, ctx, "relevance", [src]);
    expect(calls).toBe(1);
  });
});

describe("remote only", () => {
  it("skips sources that can't filter for remote jobs and passes the flag on", async () => {
    let seen: boolean | undefined;
    const res = await searchAll({ keywords: "remote-test", location: "", remote: true }, ctx, "relevance", [
      fake("jooble", {}),
      fake("himalayas", { remoteFilter: true, search: async (q) => ((seen = q.remote), { jobs: [] }) }),
    ]);
    expect(res.sources.find((s) => s.source === "jooble")?.skipped).toMatch(/remote/);
    expect(res.sources.find((s) => s.source === "himalayas")?.skipped).toBeUndefined();
    expect(seen).toBe(true);
  });
});
