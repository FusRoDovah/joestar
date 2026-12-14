import type { Job, Source } from "../types";
import { fetchJson, isoDate, plainText } from "../http";

// Careerjet publisher API: https://www.careerjet.im/partners/api
// Every call must carry the IP and user agent of the person searching.
const ENDPOINT = "https://search.api.careerjet.net/v4/query";

interface CareerjetResponse {
  type?: string;
  hits?: number;
  message?: string;
  jobs?: {
    title?: string;
    company?: string;
    date?: string;
    description?: string;
    locations?: string;
    salary?: string;
    url?: string;
  }[];
}

export const careerjet: Source = {
  id: "careerjet",
  label: "Careerjet",
  unavailable() {
    return process.env.CAREERJET_API_KEY ? undefined : "CAREERJET_API_KEY is not set";
  },
  async search(query, ctx, signal) {
    const params = new URLSearchParams({
      locale_code: process.env.CAREERJET_LOCALE || "de_DE",
      keywords: query.keywords,
      page: String(query.page ?? 1),
      page_size: "25",
      user_ip: ctx.userIp,
      user_agent: ctx.userAgent,
    });
    if (query.location) params.set("location", query.location);
    if (query.radius) params.set("radius", String(query.radius));

    const auth = Buffer.from(`${process.env.CAREERJET_API_KEY}:`).toString("base64");
    const data = await fetchJson<CareerjetResponse>(`${ENDPOINT}?${params}`, {
      headers: { Authorization: `Basic ${auth}`, Accept: "application/json" },
      signal,
    });
    if (data.type && data.type !== "JOBS") {
      // LOCATIONS means the location was ambiguous; ERROR carries a message.
      throw new Error(data.message || `Careerjet answered ${data.type}`);
    }
    const jobs: Job[] = (data.jobs ?? []).flatMap((j) =>
      j.url
        ? [
            {
              id: `careerjet-${j.url}`,
              title: plainText(j.title) ?? "Job",
              company: plainText(j.company),
              location: plainText(j.locations),
              salary: plainText(j.salary),
              snippet: plainText(j.description),
              published: isoDate(j.date),
              url: j.url,
              source: "careerjet" as const,
            },
          ]
        : [],
    );
    return { jobs, total: data.hits };
  },
};
