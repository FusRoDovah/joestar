import { sources as allSources } from "./sources";
import { mergeResults } from "./merge";
import { applyFilters, noneHidden, type HiddenCounts } from "./filters";
import type { Job, RequestContext, SearchQuery, Source, SourceResult } from "./types";

const TIMEOUT_MS = Number(process.env.SOURCE_TIMEOUT_MS) || 6000;
const CACHE_TTL_MS = (Number(process.env.CACHE_TTL_MINUTES) || 15) * 60_000;
const CACHE_MAX = 200;

const cache = new Map<string, { at: number; result: SourceResult }>();

function cacheKey(source: Source, q: SearchQuery) {
  return JSON.stringify([
    source.id,
    q.keywords.toLowerCase(),
    q.location.toLowerCase(),
    q.radius ?? 0,
    q.page ?? 1,
    q.remote ? 1 : 0,
    q.minSalary ?? 0,
    q.maxAgeDays ?? 0,
    q.hours ?? "",
    q.exclude ?? [],
  ]);
}

async function runSource(source: Source, query: SearchQuery, ctx: RequestContext): Promise<SourceResult> {
  const skipped = source.unavailable() ?? (query.remote && !source.remoteFilter ? "can't filter for remote jobs" : undefined);
  if (skipped) return { source: source.id, jobs: [], skipped, ms: 0 };

  const key = cacheKey(source, query);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.result;

  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const { jobs, total } = await source.search(query, ctx, controller.signal);
    const result: SourceResult = { source: source.id, jobs, total, ms: Date.now() - started };
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
    cache.set(key, { at: Date.now(), result });
    return result;
  } catch (err) {
    const error = controller.signal.aborted
      ? `no answer within ${TIMEOUT_MS / 1000} s`
      : err instanceof Error
        ? err.message
        : String(err);
    return { source: source.id, jobs: [], error, ms: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

export interface SearchResponse {
  jobs: Job[];
  /** Per source: `fetched` jobs came back, `count` of them passed the filters. */
  sources: (Omit<SourceResult, "jobs"> & { label: string; count: number; fetched: number })[];
  /** How many jobs the filters left out, by reason. `unstated`: hidden because they don't say. */
  hidden: HiddenCounts;
}

export async function searchAll(
  query: SearchQuery,
  ctx: RequestContext,
  sort: "relevance" | "date" = "relevance",
  sources: Source[] = allSources,
): Promise<SearchResponse> {
  const results = await Promise.all(sources.map((s) => runSource(s, query, ctx)));
  const hidden = noneHidden();
  // Filter each source's jobs, keeping those that don't state a detail; after
  // merging, a job may have gained the detail from a copy on another source.
  const lenient = { ...query, strict: false };
  const filtered = results.map((r) => {
    const own = noneHidden();
    const jobs = applyFilters(r.jobs, lenient, own);
    for (const k of Object.keys(own) as (keyof HiddenCounts)[]) hidden[k] += own[k];
    return jobs;
  });
  const jobs = applyFilters(mergeResults(filtered, sort), query, hidden);
  return {
    jobs,
    sources: results.map(({ jobs: raw, ...rest }, i) => ({
      ...rest,
      label: sources.find((s) => s.id === rest.source)!.label,
      fetched: raw.length,
      count: filtered[i].length,
      hidden: raw.length - filtered[i].length || undefined,
    })),
    hidden,
  };
}
