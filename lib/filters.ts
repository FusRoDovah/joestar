import type { Hours, Job, SearchQuery } from "./types";

/** Working hours per year used to turn hourly, daily, weekly and monthly pay into a yearly figure. */
const PER_YEAR = { hour: 2080, day: 220, week: 52, month: 12, year: 1 } as const;
export type PayPeriod = keyof typeof PER_YEAR;

/**
 * Turns a pay range into gross euros per year. When the period is unknown it
 * is guessed from the size of the number: under 200 is hourly, under 20,000
 * is monthly, the rest is yearly.
 */
export function yearlySalary(min: number | undefined | null, max: number | undefined | null, period?: PayPeriod) {
  const lo = min && min > 0 ? min : undefined;
  const hi = max && max > 0 ? max : undefined;
  if (!lo && !hi) return undefined;
  const ref = (hi ?? lo)!;
  const p: PayPeriod = period ?? (ref < 200 ? "hour" : ref < 20_000 ? "month" : "year");
  const f = PER_YEAR[p];
  return { min: Math.round((lo ?? hi)! * f), max: Math.round((hi ?? lo)! * f) };
}

/** Reads a number written the German or English way: "45.000", "45,000", "45k", "12,50". */
function readNumber(raw: string): number | undefined {
  let s = raw.trim().toLowerCase();
  let factor = 1;
  if (/k$/.test(s)) {
    factor = 1000;
    s = s.slice(0, -1).trim();
  }
  // Thousands separators: a dot or comma followed by exactly three digits.
  s = s.replace(/[.,'\s](?=\d{3}(?:\D|$))/g, "");
  s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n * factor : undefined;
}

/**
 * Reads a salary given as text, such as "45.000 € - 55.000 € pro Jahr",
 * "3.200 EUR monatlich" or "15,50 €/Std.". Returns euros per year, or
 * undefined when there is no amount in euros.
 */
export function parseSalaryText(text: string | undefined): { min: number; max: number } | undefined {
  if (!text) return undefined;
  const t = text.toLowerCase();
  // Other currencies can't be compared with a minimum in euros.
  if (/[$£₹¥]|\b(usd|gbp|chf|pln|inr)\b/.test(t)) return undefined;
  const numbers = [...t.matchAll(/\d[\d.,'\s]*\d\s*k\b|\d[\d.,']*k\b|\d[\d.,']*\d|\d/g)]
    .map((m) => readNumber(m[0]))
    .filter((n): n is number => n !== undefined && n >= 5);
  if (!numbers.length) return undefined;
  const period: PayPeriod | undefined = /stunde|std\b|std\.|\/\s*h\b|hour|hourly|pro h\b/.test(t)
    ? "hour"
    : /\btag\b|täglich|day|daily/.test(t)
      ? "day"
      : /woche|wöchentlich|week/.test(t)
        ? "week"
        : /monat|mtl|month|\/\s*m\b/.test(t)
          ? "month"
          : /jahr|jährlich|p\.\s?a\.|year|annual|annum/.test(t)
            ? "year"
            : undefined;
  return yearlySalary(Math.min(...numbers), Math.max(...numbers), period);
}

/** Reads full or part time from text such as "Full-time", "Teilzeit" or "Vollzeit, Teilzeit". */
export function parseHours(...texts: (string | undefined | null)[]): Hours | undefined {
  const t = texts.filter(Boolean).join(" ").toLowerCase();
  const full = /full[\s-]?time|vollzeit/.test(t);
  const part = /part[\s-]?time|teilzeit|minijob|werkstudent/.test(t);
  if (full && part) return "both";
  if (full) return "full";
  if (part) return "part";
  return undefined;
}

/** Splits the exclude field into lower-case terms. Commas separate terms, so a term can have spaces. */
export function excludeTerms(input: string | undefined): string[] {
  return [
    ...new Set(
      (input ?? "")
        .split(/[,;\n]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s.length > 1),
    ),
  ].slice(0, 20);
}

export type HideReason = "salary" | "date" | "hours" | "exclude";
export type Unstated = "salary" | "date" | "hours";

/** The oldest posting date (YYYY-MM-DD) that is still recent enough. */
export function oldestDate(maxAgeDays: number, now = new Date()): string {
  return new Date(now.getTime() - maxAgeDays * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Checks a job against the filters. Returns why it fails, or the filters it
 * can't be checked against because it doesn't say (e.g. no salary).
 */
export function checkJob(job: Job, q: SearchQuery, now = new Date()): { hide?: HideReason; unstated: Unstated[] } {
  const unstated: Unstated[] = [];

  if (q.exclude?.length) {
    const text = [job.title, job.company, job.snippet].filter(Boolean).join(" ").toLowerCase();
    if (q.exclude.some((term) => text.includes(term))) return { hide: "exclude", unstated };
  }
  if (q.minSalary) {
    if (!job.salaryYearly) unstated.push("salary");
    else if (job.salaryYearly.max < q.minSalary) return { hide: "salary", unstated };
  }
  if (q.maxAgeDays) {
    if (!job.published) unstated.push("date");
    else if (job.published < oldestDate(q.maxAgeDays, now)) return { hide: "date", unstated };
  }
  if (q.hours) {
    if (!job.hours) unstated.push("hours");
    else if (job.hours !== "both" && job.hours !== q.hours) return { hide: "hours", unstated };
  }
  return { unstated };
}

export type HiddenCounts = Record<HideReason | "unstated", number>;

export const noneHidden = (): HiddenCounts => ({ salary: 0, date: 0, hours: 0, exclude: 0, unstated: 0 });

/**
 * Keeps the jobs that pass the filters. Jobs that don't state a filtered
 * detail are kept and marked in `unstated`, unless `strict` is set.
 */
export function applyFilters(jobs: Job[], q: SearchQuery, hidden = noneHidden(), now = new Date()): Job[] {
  return jobs.flatMap((job) => {
    const { hide, unstated } = checkJob(job, q, now);
    if (hide) {
      hidden[hide]++;
      return [];
    }
    if (unstated.length && q.strict) {
      hidden.unstated++;
      return [];
    }
    if (unstated.length) return [{ ...job, unstated }];
    if (!job.unstated) return [job];
    const { unstated: _old, ...rest } = job;
    return [rest];
  });
}

export function hasFilters(q: SearchQuery): boolean {
  return Boolean(q.minSalary || q.maxAgeDays || q.hours || q.exclude?.length);
}
