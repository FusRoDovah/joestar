import { sources as allSources } from "./sources";
import { mergeResults } from "./merge";
import type { Job, RequestContext, SearchQuery, Source, SourceResult } from "./types";

const TIMEOUT_MS = Number(process.env.SOURCE_TIMEOUT_MS) || 6000;
const CACHE_TTL_MS = (Number(process.env.CACHE_TTL_MINUTES) || 15) * 60_000;
const CACHE_MAX = 200;

const cache = new Map<string, { at: number; result: SourceResult }>();

function cacheKey(source: Source, q: SearchQuery) {
  return JSON.stringify([source.id, q.keywords.toLowerCase(), q.location.toLowerCase(), q.radius ?? 0, q.page ?? 1, q.remote ? 1 : 0]);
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
  sources: (Omit<SourceResult, "jobs"> & { label: string; count: number })[];
}

export async function searchAll(
  query: SearchQuery,
  ctx: RequestContext,
  sort: "relevance" | "date" = "relevance",
  sources: Source[] = allSources,
): Promise<SearchResponse> {
  const results = await Promise.all(sources.map((s) => runSource(s, query, ctx)));
  return {
    jobs: mergeResults(
      results.map((r) => r.jobs),
      sort,
    ),
    sources: results.map(({ jobs, ...rest }) => ({
      ...rest,
      label: sources.find((s) => s.id === rest.source)!.label,
      count: jobs.length,
    })),
  };
}
