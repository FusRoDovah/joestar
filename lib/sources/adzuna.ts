import type { Job, Source } from "../types";
import { fetchJson, isoDate, plainText } from "../http";

// Adzuna API: https://developer.adzuna.com
// The free key is for evaluation. A product that earns money needs a licence,
// and published results must show the Adzuna attribution (see the page footer).
interface AdzunaResponse {
  count?: number;
  results?: {
    id: string;
    title?: string;
    description?: string;
    redirect_url?: string;
    created?: string;
    salary_min?: number;
    salary_max?: number;
    company?: { display_name?: string };
    location?: { display_name?: string };
  }[];
}

const euro = (n: number) => `${Math.round(n).toLocaleString("de-DE")} €`;

export const adzuna: Source = {
  id: "adzuna",
  label: "Adzuna",
  unavailable() {
    return process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY ? undefined : "ADZUNA_APP_ID / ADZUNA_APP_KEY are not set";
  },
  async search(query, _ctx, signal) {
    const params = new URLSearchParams({
      app_id: process.env.ADZUNA_APP_ID!,
      app_key: process.env.ADZUNA_APP_KEY!,
      what: query.keywords,
      results_per_page: "25",
    });
    if (query.location) params.set("where", query.location);
    if (query.radius) params.set("distance", String(query.radius));
    const page = query.page ?? 1;
    const data = await fetchJson<AdzunaResponse>(`https://api.adzuna.com/v1/api/jobs/de/search/${page}?${params}`, {
      headers: { Accept: "application/json" },
      signal,
    });
    const jobs: Job[] = (data.results ?? []).flatMap((j) => {
      if (!j.redirect_url) return [];
      const salary =
        j.salary_min && j.salary_max && j.salary_min !== j.salary_max
          ? `${euro(j.salary_min)} – ${euro(j.salary_max)}`
          : j.salary_min
            ? euro(j.salary_min)
            : undefined;
      return [
        {
          id: `adzuna-${j.id}`,
          title: plainText(j.title) ?? "Job",
          company: plainText(j.company?.display_name),
          location: plainText(j.location?.display_name),
          salary,
          snippet: plainText(j.description),
          published: isoDate(j.created),
          url: j.redirect_url,
          source: "adzuna" as const,
        },
      ];
    });
    return { jobs, total: data.count };
  },
};
