import type { Job, SourceId } from "./types";

const GENDER = /\((?:m|w|f|d|x|i|div)(?:\s*[\/|,]\s*(?:m|w|f|d|x|i|div))*\)|\b(?:m|w|f)\/(?:m|w|f)\/(?:d|x|i)\b/gi;
const LEGAL_FORM = /\b(gmbh(?:\s*&\s*co\.?\s*kg)?|ag|kg|ohg|se|ug|e\.?\s?v\.?|mbh|inc|ltd|llc)\b\.?/gi;

function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function normalizeTitle(title: string): string {
  return norm(title.replace(GENDER, " ").replace(/\*innen|:innen|\/innen|\/-?in\b|\(in\)/gi, ""));
}

export function normalizeCompany(company: string): string {
  return norm(company.replace(LEGAL_FORM, " "));
}

/** The city part of a location such as "10115 Berlin" or "Berlin, Mitte". */
export function normalizeCity(location: string): string {
  const city = location.replace(/\b\d{4,5}\b/g, " ").split(/[,(\/-]/)[0] ?? "";
  return norm(city);
}

/** Jobs with the same title, company and city are treated as one job. */
export function dedupeKey(job: Job): string | undefined {
  if (!job.company) return undefined;
  const title = normalizeTitle(job.title);
  const company = normalizeCompany(job.company);
  if (!title || !company) return undefined;
  return [title, company, job.location ? normalizeCity(job.location) : ""].join("|");
}

/**
 * Folds `job` into `existing` when it's the same job from another source:
 * keeps that source's link and fills in fields the first copy lacks.
 */
function fold(existing: Job, job: Job) {
  const have = new Set<SourceId>([existing.source, ...(existing.alsoOn ?? []).map((a) => a.source)]);
  for (const link of [{ source: job.source, url: job.url }, ...(job.alsoOn ?? [])]) {
    if (have.has(link.source)) continue;
    have.add(link.source);
    existing.alsoOn = [...(existing.alsoOn ?? []), link];
  }
  existing.salary ??= job.salary;
  existing.salaryYearly ??= job.salaryYearly;
  existing.hours ??= job.hours;
  existing.snippet ??= job.snippet;
  existing.published ??= job.published;
  existing.remote ??= job.remote;
}

/**
 * Merges the result lists of several sources. Keeps each source's own order
 * (its relevance ranking) by taking one job from each list in turn, and folds
 * duplicates into the first copy, noting the other sources in `alsoOn`.
 */
export function mergeResults(lists: Job[][], sort: "relevance" | "date" = "relevance"): Job[] {
  const merged: Job[] = [];
  const byKey = new Map<string, Job>();
  const longest = Math.max(0, ...lists.map((l) => l.length));

  for (let i = 0; i < longest; i++) {
    for (const list of lists) {
      const job = list[i];
      if (!job) continue;
      const key = dedupeKey(job);
      const existing = key ? byKey.get(key) : undefined;
      if (existing) {
        fold(existing, job);
        continue;
      }
      const copy = { ...job, alsoOn: job.alsoOn && [...job.alsoOn] };
      if (key) byKey.set(key, copy);
      merged.push(copy);
    }
  }

  if (sort === "date") {
    // Stable sort: jobs without a date keep their place relative to each other, at the end.
    return merged
      .map((job, i) => ({ job, i }))
      .sort((a, b) => (b.job.published ?? "").localeCompare(a.job.published ?? "") || a.i - b.i)
      .map(({ job }) => job);
  }
  return merged;
}

/**
 * Adds the next page of results to the ones already shown. A job already
 * shown (by id, or the same job from another source) is folded into it, so it
 * gains that source's link instead of appearing twice.
 */
export function appendResults(shown: Job[], next: Job[]): Job[] {
  const result = shown.map((j) => ({ ...j, alsoOn: j.alsoOn && [...j.alsoOn] }));
  const ids = new Set(result.map((j) => j.id));
  const byKey = new Map<string, Job>();
  for (const j of result) {
    const key = dedupeKey(j);
    if (key && !byKey.has(key)) byKey.set(key, j);
  }
  for (const job of next) {
    if (ids.has(job.id)) continue;
    const key = dedupeKey(job);
    const existing = key ? byKey.get(key) : undefined;
    if (existing) {
      fold(existing, job);
      continue;
    }
    const copy = { ...job, alsoOn: job.alsoOn && [...job.alsoOn] };
    if (key) byKey.set(key, copy);
    ids.add(job.id);
    result.push(copy);
  }
  return result;
}
