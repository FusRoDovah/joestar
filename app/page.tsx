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
}

function toSearchParams({ remote, ...rest }: Params) {
  const qs = new URLSearchParams(rest);
  if (remote) qs.set("remote", "1");
  return qs;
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
    const p = new URLSearchParams(window.location.search);
    const initial = {
      q: p.get("q") ?? "",
      where: p.get("where") ?? "",
      radius: p.get("radius") ?? "25",
      sort: p.get("sort") ?? "relevance",
      remote: p.get("remote") === "1",
    };
    setQ(initial.q);
    setWhere(initial.where);
    setRadius(initial.radius);
    setSort(initial.sort);
    setRemote(initial.remote);
    if (initial.q) run(initial, 1);
  }, [run]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    run({ q, where, radius, sort, remote }, 1);
  }

  const active = status.filter((s) => !s.skipped);
  const moreAvailable = active.some((s) => s.count > 0 && (s.total === undefined || s.total > page * 25)) && page < 10;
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

      {searched && !loading && jobs.length === 0 && !error && <p className="empty">No jobs found. Try a broader term or a larger radius.</p>}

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
        <button className="more" onClick={() => run({ q, where, radius, sort, remote }, page + 1)} disabled={loading}>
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
