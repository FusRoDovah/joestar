"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import type { Job } from "@/lib/types";
import type { SearchResponse } from "@/lib/search";
import { appendResults } from "@/lib/merge";

type Status = SearchResponse["sources"];

const SOURCE_LABEL: Record<string, string> = {
  arbeitsagentur: "Arbeitsagentur",
  jooble: "Jooble",
  careerjet: "Careerjet",
  adzuna: "Adzuna",
  arbeitnow: "Arbeitnow",
  himalayas: "Himalayas",
};

interface Params {
  q: string;
  where: string;
  radius: string;
  sort: string;
  remote: boolean;
  /** Minimum yearly salary in euros, "" for any. */
  salary: string;
  /** Posted within this many days, "" for any time. */
  posted: string;
  /** "full", "part" or "" for either. */
  hours: string;
  /** Comma-separated words to leave out. */
  exclude: string;
  /** Hide jobs that don't state a filtered detail. */
  strict: boolean;
}

const EMPTY: Params = { q: "", where: "", radius: "25", sort: "relevance", remote: false, salary: "", posted: "", hours: "", exclude: "", strict: false };

function toSearchParams(params: Params) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === true) qs.set(k, "1");
    else if (typeof v === "string" && v.trim()) qs.set(k, v.trim());
  }
  return qs;
}

function fromSearchParams(p: URLSearchParams): Params {
  return {
    q: p.get("q") ?? "",
    where: p.get("where") ?? "",
    radius: p.get("radius") ?? EMPTY.radius,
    sort: p.get("sort") ?? EMPTY.sort,
    remote: p.get("remote") === "1",
    salary: p.get("salary") ?? "",
    posted: p.get("posted") ?? "",
    hours: p.get("hours") ?? "",
    exclude: p.get("exclude") ?? "",
    strict: p.get("strict") === "1",
  };
}

const UNSTATED_LABEL = { salary: "salary", date: "posting date", hours: "full or part time" } as const;

/** "a", "a or b", "a, b or c" */
function orList(items: string[]) {
  return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;
}

function hiddenSummary(h: SearchResponse["hidden"]) {
  const parts = [
    h.salary && `${h.salary} below the salary`,
    h.date && `${h.date} posted earlier`,
    h.hours && `${h.hours} with other hours`,
    h.exclude && `${h.exclude} with an excluded word`,
    h.unstated && `${h.unstated} that don't say`,
  ].filter(Boolean) as string[];
  const total = h.salary + h.date + h.hours + h.exclude + h.unstated;
  return total ? `Filters hid ${total} ${total === 1 ? "job" : "jobs"}: ${parts.join(", ")}.` : undefined;
}

function formatDate(iso?: string) {
  if (!iso) return undefined;
  return new Date(iso + "T12:00:00").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export default function Home() {
  const [q, setQ] = useState("");
  const [where, setWhere] = useState("");
  const [radius, setRadius] = useState("25");
  const [sort, setSort] = useState("relevance");
  const [remote, setRemote] = useState(false);
  const [salary, setSalary] = useState("");
  const [posted, setPosted] = useState("");
  const [hours, setHours] = useState("");
  const [exclude, setExclude] = useState("");
  const [strict, setStrict] = useState(false);
  const [hidden, setHidden] = useState<SearchResponse["hidden"]>();
  const [page, setPage] = useState(1);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [status, setStatus] = useState<Status>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [searched, setSearched] = useState(false);

  const run = useCallback(
    async (params: Params, nextPage: number) => {
      setLoading(true);
      setError(undefined);
      const qs = toSearchParams(params);
      qs.set("page", String(nextPage));
      try {
        const res = await fetch(`/api/search?${qs}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        const result = data as SearchResponse;
        setJobs((prev) => (nextPage === 1 ? result.jobs : appendResults(prev, result.jobs)));
        setStatus(result.sources);
        // Add up what the filters hid across loaded pages.
        setHidden((prev) =>
          nextPage === 1 || !prev
            ? result.hidden
            : (Object.fromEntries(
                Object.entries(prev).map(([k, v]) => [k, v + result.hidden[k as keyof typeof prev]]),
              ) as SearchResponse["hidden"]),
        );
        setPage(nextPage);
        setSearched(true);
        window.history.replaceState(null, "", `?${toSearchParams(params)}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  // Run the search from the URL on first load, so searches can be bookmarked.
  useEffect(() => {
    const initial = fromSearchParams(new URLSearchParams(window.location.search));
    setSalary(initial.salary);
    setPosted(initial.posted);
    setHours(initial.hours);
    setExclude(initial.exclude);
    setStrict(initial.strict);
    setQ(initial.q);
    setWhere(initial.where);
    setRadius(initial.radius);
    setSort(initial.sort);
    setRemote(initial.remote);
    if (initial.q) run(initial, 1);
  }, [run]);

  const params: Params = { q, where, radius, sort, remote, salary, posted, hours, exclude, strict };

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    run(params, 1);
  }

  /** Changes "hide jobs that don't say" and searches again right away. */
  function toggleStrict(value: boolean) {
    setStrict(value);
    if (q.trim() && searched) run({ ...params, strict: value }, 1);
  }

  const active = status.filter((s) => !s.skipped);
  // A page may be fully filtered out, so "more" depends on what the source sent, not on what passed.
  const moreAvailable = active.some((s) => s.fetched > 0 && (s.total === undefined || s.total > page * 25)) && page < 10;
  const filtering = Boolean(salary || posted || hours || exclude.trim());
  const unstatedKinds = [...new Set(jobs.flatMap((j) => j.unstated ?? []))];
  const unstatedCount = jobs.filter((j) => j.unstated?.length).length;
  const hiddenNote = hidden && hiddenSummary(hidden);
  const adzunaShown = jobs.some((j) => j.source === "adzuna" || j.alsoOn?.some((a) => a.source === "adzuna"));

  return (
    <main>
      <header>
        <h1>joestar</h1>
        <p className="tagline">One search across German job boards and remote jobs</p>
      </header>

      <form onSubmit={onSubmit} className="search">
        <label>
          <span>What</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Job title, skill or company" autoFocus />
        </label>
        <label>
          <span>Where</span>
          <input value={where} onChange={(e) => setWhere(e.target.value)} placeholder="City or postcode" />
        </label>
        <label className="narrow">
          <span>Radius</span>
          <select value={radius} onChange={(e) => setRadius(e.target.value)}>
            <option value="0">Exact</option>
            <option value="10">10 km</option>
            <option value="25">25 km</option>
            <option value="50">50 km</option>
            <option value="100">100 km</option>
          </select>
        </label>
        <label className="narrow">
          <span>Sort</span>
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="relevance">Relevance</option>
            <option value="date">Newest</option>
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={remote} onChange={(e) => setRemote(e.target.checked)} />
          <span>Remote only</span>
        </label>
        <button type="submit" disabled={loading || !q.trim()}>
          {loading && page === 1 ? "Searching…" : "Search"}
        </button>
        <div className="filters">
          <label className="narrow">
            <span>Min. salary</span>
            <select value={salary} onChange={(e) => setSalary(e.target.value)}>
              <option value="">Any</option>
              {[30, 40, 50, 60, 70, 80, 100].map((k) => (
                <option key={k} value={k * 1000}>
                  {k}k €/year
                </option>
              ))}
            </select>
          </label>
          <label className="narrow">
            <span>Posted</span>
            <select value={posted} onChange={(e) => setPosted(e.target.value)}>
              <option value="">Any time</option>
              <option value="1">Last 24 hours</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
            </select>
          </label>
          <label className="narrow">
            <span>Hours</span>
            <select value={hours} onChange={(e) => setHours(e.target.value)}>
              <option value="">Full or part time</option>
              <option value="full">Full time</option>
              <option value="part">Part time</option>
            </select>
          </label>
          <label>
            <span>Leave out jobs with</span>
            <input value={exclude} onChange={(e) => setExclude(e.target.value)} placeholder="e.g. Zeitarbeit, Praktikum" />
          </label>
        </div>
      </form>

      {error && <p className="error">Search failed: {error}</p>}

      {status.length > 0 && (
        <ul className="sources">
          {status.map((s) => (
            <li key={s.source} className={s.error ? "bad" : s.skipped ? "off" : "ok"} title={s.error || s.skipped || `${s.ms} ms`}>
              <strong>{s.label}</strong>{" "}
              {s.skipped ? "off" : s.error ? "failed" : `${s.count}${s.total !== undefined ? ` of ${s.total.toLocaleString("de-DE")}` : ""}`}
            </li>
          ))}
        </ul>
      )}

      {searched && filtering && (hiddenNote || unstatedCount > 0 || strict) && (
        <div className="filter-note">
          {hiddenNote && <p>{hiddenNote}</p>}
          {!strict && unstatedCount > 0 && (
            <p>
              {unstatedCount} {unstatedCount === 1 ? "job below doesn't" : "jobs below don't"} state the{" "}
              {orList(unstatedKinds.map((k) => UNSTATED_LABEL[k]))}, so the filter couldn't check {unstatedCount === 1 ? "it. It is" : "them. They are"} marked.
            </p>
          )}
          <label className="check">
            <input type="checkbox" checked={strict} onChange={(e) => toggleStrict(e.target.checked)} />
            <span>Hide jobs that don't say</span>
          </label>
        </div>
      )}

      {searched && !loading && jobs.length === 0 && !error && (
        <p className="empty">
          No jobs found. Try a broader term or a larger radius{filtering ? ", or loosen the filters" : ""}.
        </p>
      )}

      <ol className="results">
        {jobs.map((job) => (
          <li key={job.id}>
            <a href={job.url} target="_blank" rel="noopener noreferrer nofollow" className="title">
              {job.title}
            </a>
            <div className="meta">
              {[job.company, job.location, job.salary, formatDate(job.published)].filter(Boolean).join(" · ")}
            </div>
            {job.snippet && <p className="snippet">{job.snippet}</p>}
            <div className="badges">
              {job.remote && <span className="badge remote">Remote</span>}
              {job.hours && job.hours !== "both" && hours && <span className="badge">{job.hours === "full" ? "Full time" : "Part time"}</span>}
              {job.unstated?.map((k) => (
                <span key={k} className="badge unstated" title="This ad doesn't say, so the filter couldn't check it">
                  No {UNSTATED_LABEL[k]} given
                </span>
              ))}
              {job.alsoOn?.length ? <span className="open-on">Open on</span> : null}
              {[{ source: job.source, url: job.url }, ...(job.alsoOn ?? [])].map((link) => (
                <a
                  key={link.source}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className={`badge link ${link.source}`}
                  title={`Open this job on ${SOURCE_LABEL[link.source]}`}
                >
                  {SOURCE_LABEL[link.source]} ↗
                </a>
              ))}
            </div>
          </li>
        ))}
      </ol>

      {jobs.length > 0 && moreAvailable && (
        <button className="more" onClick={() => run(params, page + 1)} disabled={loading}>
          {loading ? "Loading…" : "Load more"}
        </button>
      )}

      <footer>
        Results link to the original ads. Sources: Bundesagentur für Arbeit, Jooble, Careerjet,{" "}
        <a href="https://www.arbeitnow.com" target="_blank" rel="noopener noreferrer">
          Arbeitnow
        </a>
        ,{" "}
        <a href="https://himalayas.app" target="_blank" rel="noopener noreferrer">
          remote jobs via Himalayas
        </a>
        {adzunaShown && (
          <>
            {", "}
            <a href="https://www.adzuna.de" target="_blank" rel="noopener noreferrer" className="adzuna-attribution">
              Jobs by Adzuna
            </a>
          </>
        )}
        .
      </footer>
    </main>
  );
}
