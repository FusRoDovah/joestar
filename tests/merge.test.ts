import { describe, expect, it } from "vitest";
import { appendResults, dedupeKey, mergeResults, normalizeCity, normalizeCompany, normalizeTitle } from "@/lib/merge";
import type { Job } from "@/lib/types";

const job = (over: Partial<Job>): Job => ({ id: Math.random().toString(36), title: "Developer", url: "https://x", source: "jooble", ...over });

describe("normalisation", () => {
  it("drops gender markers from titles", () => {
    expect(normalizeTitle("Softwareentwickler (m/w/d)")).toBe("softwareentwickler");
    expect(normalizeTitle("Softwareentwickler m/w/d")).toBe("softwareentwickler");
    expect(normalizeTitle("Software-Entwickler*innen")).toBe("software entwickler");
  });
  it("drops legal forms from company names", () => {
    expect(normalizeCompany("Muster GmbH & Co. KG")).toBe("muster");
    expect(normalizeCompany("Muster AG")).toBe("muster");
  });
  it("takes the city from a location", () => {
    expect(normalizeCity("10115 Berlin")).toBe("berlin");
    expect(normalizeCity("Berlin, Mitte")).toBe("berlin");
    expect(normalizeCity("München")).toBe("munchen");
  });
  it("has no key without a company", () => {
    expect(dedupeKey(job({ company: undefined }))).toBeUndefined();
  });
});

describe("mergeResults", () => {
  it("folds the same job from two sources into one, keeping the first", () => {
    const a = job({ id: "ba-1", source: "arbeitsagentur", title: "Koch (m/w/d)", company: "Hotel Adler GmbH", location: "80331 München" });
    const b = job({ id: "j-1", source: "jooble", title: "Koch m/w/d", company: "Hotel Adler", location: "München", salary: "3.000 €" });
    const merged = mergeResults([[a], [b]]);
    expect(merged).toHaveLength(1);
    expect(merged[0].id).toBe("ba-1");
    expect(merged[0].alsoOn).toEqual([{ source: "jooble", url: b.url }]);
    expect(merged[0].salary).toBe("3.000 €");
  });

  it("interleaves sources to keep each one's ranking", () => {
    const merged = mergeResults([
      [job({ id: "a1" }), job({ id: "a2" })],
      [job({ id: "b1", source: "careerjet" })],
    ]);
    expect(merged.map((j) => j.id)).toEqual(["a1", "b1", "a2"]);
  });

  it("keeps different jobs at the same company apart", () => {
    const merged = mergeResults([
      [job({ title: "Koch", company: "Adler", location: "München" })],
      [job({ title: "Kellner", company: "Adler", location: "München", source: "careerjet" })],
    ]);
    expect(merged).toHaveLength(2);
  });

  it("sorts newest first, undated last", () => {
    const merged = mergeResults(
      [[job({ id: "old", published: "2026-11-01" }), job({ id: "none" }), job({ id: "new", published: "2026-12-10" })]],
      "date",
    );
    expect(merged.map((j) => j.id)).toEqual(["new", "old", "none"]);
  });

  it("does not change the input jobs", () => {
    const a = job({ company: "X", source: "arbeitsagentur" });
    const b = job({ company: "X" });
    mergeResults([[a], [b]]);
    expect(a.alsoOn).toBeUndefined();
  });
});

describe("appendResults", () => {
  it("folds a job from the next page into the same job already shown", () => {
    const shown = [job({ id: "ba-1", source: "arbeitsagentur", title: "Koch", company: "Adler", location: "München", url: "https://ba/1" })];
    const next = [
      job({ id: "j-1", source: "jooble", title: "Koch (m/w/d)", company: "Adler GmbH", location: "München", url: "https://j/1" }),
      job({ id: "j-2", source: "jooble", title: "Kellner", company: "Adler", location: "München" }),
      job({ id: "ba-1", source: "arbeitsagentur", title: "Koch", company: "Adler", location: "München" }),
    ];
    const result = appendResults(shown, next);
    expect(result.map((j) => j.id)).toEqual(["ba-1", "j-2"]);
    expect(result[0].alsoOn).toEqual([{ source: "jooble", url: "https://j/1" }]);
    expect(shown[0].alsoOn).toBeUndefined();
  });

  it("lists each source once", () => {
    const a = job({ id: "a", source: "arbeitsagentur", company: "X", url: "https://ba" });
    const b = job({ id: "b", source: "jooble", company: "X", url: "https://j1" });
    const c = job({ id: "c", source: "jooble", company: "X", url: "https://j2" });
    expect(mergeResults([[a], [b, c]])[0].alsoOn).toEqual([{ source: "jooble", url: "https://j1" }]);
  });
});
