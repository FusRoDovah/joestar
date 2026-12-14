import { describe, expect, it } from "vitest";
import { applyFilters, checkJob, excludeTerms, noneHidden, parseHours, parseSalaryText, yearlySalary } from "@/lib/filters";
import type { Job, SearchQuery } from "@/lib/types";

const now = new Date("2026-12-14T12:00:00Z");
const base: SearchQuery = { keywords: "koch", location: "" };
const job = (over: Partial<Job> = {}): Job => ({ id: "1", title: "Koch", url: "u", source: "jooble", ...over });

describe("salary text", () => {
  it("reads yearly ranges in German notation", () => {
    expect(parseSalaryText("45.000 € - 55.000 € pro Jahr")).toEqual({ min: 45000, max: 55000 });
    expect(parseSalaryText("50k–60k EUR")).toEqual({ min: 50000, max: 60000 });
  });
  it("turns monthly and hourly pay into yearly pay", () => {
    expect(parseSalaryText("3.200 € monatlich")).toEqual({ min: 38400, max: 38400 });
    expect(parseSalaryText("15,50 €/Std.")).toEqual({ min: 32240, max: 32240 });
  });
  it("guesses the period from the size when it isn't given", () => {
    expect(parseSalaryText("3500 €")).toEqual({ min: 42000, max: 42000 });
    expect(yearlySalary(60000, undefined)).toEqual({ min: 60000, max: 60000 });
  });
  it("treats other currencies and text without numbers as unknown", () => {
    expect(parseSalaryText("$120,000")).toBeUndefined();
    expect(parseSalaryText("attraktive Vergütung")).toBeUndefined();
    expect(parseSalaryText(undefined)).toBeUndefined();
  });
});

describe("hours and exclude terms", () => {
  it("reads full and part time in English and German", () => {
    expect(parseHours("Full-time")).toBe("full");
    expect(parseHours("Teilzeit")).toBe("part");
    expect(parseHours("Vollzeit", "Teilzeit")).toBe("both");
    expect(parseHours("Contractor")).toBeUndefined();
  });
  it("splits terms on commas and keeps spaces inside a term", () => {
    expect(excludeTerms("Zeitarbeit, Senior Manager,,x")).toEqual(["zeitarbeit", "senior manager"]);
  });
});

describe("checkJob", () => {
  it("hides jobs below the minimum salary, using the top of the range", () => {
    const q = { ...base, minSalary: 50000 };
    expect(checkJob(job({ salaryYearly: { min: 40000, max: 48000 } }), q, now).hide).toBe("salary");
    expect(checkJob(job({ salaryYearly: { min: 45000, max: 55000 } }), q, now).hide).toBeUndefined();
  });
  it("hides older jobs and keeps the last day for 24 hours", () => {
    const q = { ...base, maxAgeDays: 1 };
    expect(checkJob(job({ published: "2026-12-12" }), q, now).hide).toBe("date");
    expect(checkJob(job({ published: "2026-12-13" }), q, now).hide).toBeUndefined();
  });
  it("hides other hours but keeps jobs offering both", () => {
    const q = { ...base, hours: "part" as const };
    expect(checkJob(job({ hours: "full" }), q, now).hide).toBe("hours");
    expect(checkJob(job({ hours: "both" }), q, now).hide).toBeUndefined();
  });
  it("hides jobs naming an excluded word in title, company or snippet", () => {
    const q = { ...base, exclude: ["zeitarbeit"] };
    expect(checkJob(job({ snippet: "Wir sind ein Zeitarbeit-Unternehmen" }), q, now).hide).toBe("exclude");
    expect(checkJob(job({ company: "Adler GmbH" }), q, now).hide).toBeUndefined();
  });
  it("lists the details a job doesn't state", () => {
    const q = { ...base, minSalary: 40000, maxAgeDays: 7, hours: "full" as const };
    expect(checkJob(job(), q, now)).toEqual({ unstated: ["salary", "date", "hours"] });
  });
});

describe("applyFilters", () => {
  const q = { ...base, minSalary: 40000 };
  const jobs = [job({ id: "a" }), job({ id: "b", salaryYearly: { min: 30000, max: 35000 } }), job({ id: "c", salaryYearly: { min: 50000, max: 50000 } })];

  it("keeps jobs without a salary, marked, and counts the hidden ones", () => {
    const hidden = noneHidden();
    const kept = applyFilters(jobs, q, hidden, now);
    expect(kept.map((j) => j.id)).toEqual(["a", "c"]);
    expect(kept[0].unstated).toEqual(["salary"]);
    expect(kept[1].unstated).toBeUndefined();
    expect(hidden).toMatchObject({ salary: 1, unstated: 0 });
  });

  it("hides jobs that don't say when strict", () => {
    const hidden = noneHidden();
    const kept = applyFilters(jobs, { ...q, strict: true }, hidden, now);
    expect(kept.map((j) => j.id)).toEqual(["c"]);
    expect(hidden).toMatchObject({ salary: 1, unstated: 1 });
  });
});
