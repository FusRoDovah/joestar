import type { Job, Source } from "../types";
import { fetchJson, plainText } from "../http";
import { checkJob, parseHours } from "../filters";

// Arbeitnow job board API: https://www.arbeitnow.com/blog/job-board-api
// No key. Jobs from company ATS systems, mostly Germany and the EU, updated hourly.
// Terms (https://www.arbeitnow.com/terms, section 11): pages that show the jobs
// must link back to Arbeitnow.com (see the page footer). Commercial use needs a
// paid agreement with Arbeitnow.
//
// The API has no search parameters, only pages of the newest jobs. So we load
// the first few pages once an hour and search them here.

interface ArbeitnowJob {
  slug: string;
  company_name?: string;
  title?: string;
  description?: string;
  remote?: boolean;
  url?: string;
  tags?: string[];
  job_types?: string[];
  location?: string;
  created_at?: number;
}

interface ArbeitnowResponse {
  data?: ArbeitnowJob[];
  links?: { next?: string | null };
}

const BASE = "https://www.arbeitnow.com/api/job-board-api";
const FEED_TTL_MS = 60 * 60_000;
const PAGE_SIZE = 25;

let feed: { at: number; jobs: ArbeitnowJob[] } | undefined;
let loading: Promise<ArbeitnowJob[]> | undefined;

function pagesToLoad() {
  return Math.min(Math.max(Number(process.env.ARBEITNOW_PAGES) || 3, 1), 10);
}

async function loadFeed(signal: AbortSignal): Promise<ArbeitnowJob[]> {
  if (feed && Date.now() - feed.at < FEED_TTL_MS) return feed.jobs;
  // Requests that arrive while the feed loads share one load.
  loading ??= (async () => {
    try {
      const pages = Array.from({ length: pagesToLoad() }, (_, i) => i + 1);
      const answers = await Promise.all(
        pages.map((p) =>
          fetchJson<ArbeitnowResponse>(`${BASE}?page=${p}`, { headers: { Accept: "application/json" }, signal }).catch(
            (err) => {
              // Page 1 is required; later pages may simply not exist.
              if (p === 1) throw err;
              return { data: [] } as ArbeitnowResponse;
            },
          ),
        ),
      );
      const seen = new Set<string>();
      const jobs = answers.flatMap((a) => a.data ?? []).filter((j) => j.slug && !seen.has(j.slug) && seen.add(j.slug));
      feed = { at: Date.now(), jobs };
      return jobs;
    } finally {
      loading = undefined;
    }
  })();
  return loading;
}

function words(s: string): string[] {
  return s
    .toLowerCase()
    .split(/[\s,;/]+/)
    .filter((w) => w.length > 1);
}

/** Whether every search word appears in the job's title, company, tags or types. */
export function matchesKeywords(job: ArbeitnowJob, keywords: string): boolean {
  const haystack = [job.title, job.company_name, ...(job.tags ?? []), ...(job.job_types ?? [])]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return words(keywords).every((w) => haystack.includes(w));
}

/** Remote jobs match any location; others must name the place. Radius is not supported. */
export function matchesLocation(job: ArbeitnowJob, location: string): boolean {
  const where = location.trim().toLowerCase();
  if (!where || job.remote) return true;
  const place = (job.location ?? "").toLowerCase();
  // A postcode can't be matched against city names, so let it through.
  if (/^\d{4,5}$/.test(where)) return true;
  return place.includes(where) || (place.length > 2 && where.includes(place));
}

export const arbeitnow: Source = {
  id: "arbeitnow",
  label: "Arbeitnow",
  remoteFilter: true,
  unavailable() {
    return process.env.ARBEITNOW_ENABLED === "false" ? "turned off with ARBEITNOW_ENABLED=false" : undefined;
  },
  async search(query, _ctx, signal) {
    const all = await loadFeed(signal);
    const hits = all.filter((j) => j.url && (!query.remote || j.remote) && matchesKeywords(j, query.keywords) && matchesLocation(j, query.location));
    const page = query.page ?? 1;
    const mapped = hits.map((j): Job => {
      const snippet = plainText(j.description);
      return {
        id: `arbeitnow-${j.slug}`,
        title: plainText(j.title) ?? "Job",
        company: plainText(j.company_name),
        location: plainText(j.location),
        snippet: snippet && snippet.length > 300 ? `${snippet.slice(0, 297)}…` : snippet,
        published: j.created_at ? new Date(j.created_at * 1000).toISOString().slice(0, 10) : undefined,
        url: j.url!,
        source: "arbeitnow" as const,
        remote: j.remote || undefined,
        hours: parseHours(...(j.job_types ?? [])),
      };
    });
    // The whole feed is here, so filter before cutting pages. Jobs that don't
    // say are kept; the search marks or hides them later.
    const matching = mapped.filter((j) => !checkJob(j, query).hide);
    const jobs = matching.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    return { jobs, total: matching.length };
  },
};

/** For tests: forget the loaded feed. */
export function resetArbeitnowFeed() {
  feed = undefined;
  loading = undefined;
}
