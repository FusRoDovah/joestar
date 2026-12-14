import type { Job, Source } from "../types";
import { fetchJson, isoDate, plainText } from "../http";
import { parseHours, parseSalaryText } from "../filters";

// Jooble REST API. Get a key for Germany at https://de.jooble.org/api/about
const RADII = [0, 4, 8, 16, 26, 40, 80];

interface JoobleResponse {
  totalCount?: number;
  jobs?: {
    id: number | string;
    title?: string;
    location?: string;
    snippet?: string;
    salary?: string;
    /** E.g. "Full-time" or "Part-time". */
    type?: string;
    company?: string;
    link?: string;
    updated?: string;
  }[];
}

export const jooble: Source = {
  id: "jooble",
  label: "Jooble",
  unavailable() {
    return process.env.JOOBLE_API_KEY ? undefined : "JOOBLE_API_KEY is not set";
  },
  async search(query, _ctx, signal) {
    const host = process.env.JOOBLE_HOST || "https://de.jooble.org";
    const body: Record<string, unknown> = {
      keywords: query.keywords,
      location: query.location,
      page: query.page ?? 1,
      ResultOnPage: 25,
    };
    if (query.radius) {
      // Jooble only accepts fixed radius values; take the nearest one.
      const r = query.radius;
      body.radius = String(RADII.reduce((a, b) => (Math.abs(b - r) < Math.abs(a - r) ? b : a)));
    }
    const data = await fetchJson<JoobleResponse>(`${host}/api/${process.env.JOOBLE_API_KEY}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    const jobs: Job[] = (data.jobs ?? []).flatMap((j) =>
      j.link
        ? [
            {
              id: `jooble-${j.id}`,
              title: plainText(j.title) ?? "Job",
              company: plainText(j.company),
              location: plainText(j.location),
              salary: plainText(j.salary),
              // Jooble's own salary filter isn't documented well enough to rely on, so we check it here.
              salaryYearly: parseSalaryText(j.salary),
              hours: parseHours(j.type),
              snippet: plainText(j.snippet),
              published: isoDate(j.updated),
              url: j.link,
              source: "jooble" as const,
            },
          ]
        : [],
    );
    return { jobs, total: data.totalCount };
  },
};
