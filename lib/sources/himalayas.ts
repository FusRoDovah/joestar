import type { Job, Source } from "../types";
import { fetchJson, plainText } from "../http";
import { parseHours, yearlySalary, type PayPeriod } from "../filters";

// Himalayas remote jobs API: https://himalayas.app/docs/remote-jobs-api
// Free. A key is optional (free at https://himalayas.app/signup/developer) and
// raises the limit to 60 requests a minute. Terms (https://himalayas.app/terms#api):
// show Himalayas as the source with a link (see the page footer), use
// `applicationLink` for the job link, and don't pass the jobs on to other job
// boards or Google Jobs. Keep the key on the server.
//
// All jobs are remote. We ask for jobs open to people living in Germany, which
// includes worldwide jobs. The "where" field doesn't apply to remote jobs.

interface HimalayasJob {
  guid?: string;
  title?: string;
  excerpt?: string;
  companyName?: string;
  minSalary?: number | null;
  maxSalary?: number | null;
  salaryPeriod?: string;
  currency?: string | null;
  locationRestrictions?: string[];
  /** Full Time, Part Time, Contractor, Temporary, Intern, Volunteer or Other. */
  employmentType?: string;
  pubDate?: number;
  applicationLink?: string;
}

interface HimalayasResponse {
  totalCount?: number;
  jobs?: HimalayasJob[];
}

const PERIOD: Record<string, string> = {
  hourly: "/h",
  weekly: "/week",
  fortnightly: "/2 weeks",
  monthly: "/month",
  annual: "/year",
};

export function himalayasSalary(j: HimalayasJob): string | undefined {
  const fmt = (n: number) => Math.round(n).toLocaleString("de-DE");
  const cur = j.currency === "EUR" ? "€" : (j.currency ?? "");
  const per = PERIOD[j.salaryPeriod ?? "annual"] ?? "";
  const { minSalary: min, maxSalary: max } = j;
  const amount = min && max && min !== max ? `${fmt(min)} – ${fmt(max)}` : min || max ? fmt((min || max)!) : undefined;
  return amount ? `${amount} ${cur}${per}`.replace(/\s+/g, " ").trim() : undefined;
}

const YEARLY_PERIOD: Record<string, PayPeriod | undefined> = {
  hourly: "hour",
  weekly: "week",
  monthly: "month",
  annual: "year",
};

/** Yearly pay in euros. Salaries in other currencies can't be compared, so they count as unknown. */
export function himalayasYearly(j: HimalayasJob) {
  if (j.currency !== "EUR") return undefined;
  if (j.salaryPeriod === "fortnightly") return yearlySalary((j.minSalary ?? 0) * 26, (j.maxSalary ?? 0) * 26, "year");
  return yearlySalary(j.minSalary, j.maxSalary, YEARLY_PERIOD[j.salaryPeriod ?? "annual"] ?? "year");
}

export const himalayas: Source = {
  id: "himalayas",
  label: "Himalayas",
  // Every Himalayas job is remote.
  remoteFilter: true,
  unavailable() {
    return process.env.HIMALAYAS_ENABLED === "false" ? "turned off with HIMALAYAS_ENABLED=false" : undefined;
  },
  async search(query, _ctx, signal) {
    const params = new URLSearchParams({
      q: query.keywords,
      country: process.env.HIMALAYAS_COUNTRY || "DE",
      page: String(query.page ?? 1),
    });
    if (query.hours) params.set("employment_type", query.hours === "full" ? "Full Time" : "Part Time");
    const headers: Record<string, string> = { Accept: "application/json" };
    if (process.env.HIMALAYAS_API_KEY) headers.Authorization = `Bearer ${process.env.HIMALAYAS_API_KEY}`;
    const data = await fetchJson<HimalayasResponse>(`https://himalayas.app/jobs/api/search?${params}`, { headers, signal });
    const jobs: Job[] = (data.jobs ?? []).flatMap((j) => {
      if (!j.applicationLink) return [];
      const where = j.locationRestrictions?.length ? j.locationRestrictions.join(", ") : "Worldwide";
      return [
        {
          id: `himalayas-${j.guid ?? j.applicationLink}`,
          title: plainText(j.title) ?? "Job",
          company: plainText(j.companyName),
          location: `Remote (${where})`,
          salary: himalayasSalary(j),
          salaryYearly: himalayasYearly(j),
          hours: parseHours(j.employmentType) ?? query.hours,
          snippet: plainText(j.excerpt),
          published: j.pubDate ? new Date(j.pubDate * 1000).toISOString().slice(0, 10) : undefined,
          url: j.applicationLink,
          source: "himalayas" as const,
          remote: true,
        },
      ];
    });
    return { jobs, total: data.totalCount };
  },
};
