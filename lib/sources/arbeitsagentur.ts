import type { Job, Source } from "../types";
import { fetchJson, isoDate } from "../http";

// Community-documented backend of the Arbeitsagentur job search app:
// https://github.com/bundesAPI/jobsuche-api
// Not an official open API. The BA terms ban unauthorised interface use,
// so get the BA's permission before running this on a public site.
const BASE = "https://rest.arbeitsagentur.de/jobboerse/jobsuche-service";
const CLIENT_ID = "jobboerse-jobsuche";

interface BaJob {
  refnr?: string;
  referenznummer?: string;
  titel?: string;
  beruf?: string;
  arbeitgeber?: string;
  aktuelleVeroeffentlichungsdatum?: string;
  arbeitsort?: { ort?: string; plz?: string | number; region?: string };
  externeUrl?: string | null;
}

interface BaResponse {
  stellenangebote?: BaJob[];
  maxErgebnisse?: string | number;
}

export const arbeitsagentur: Source = {
  id: "arbeitsagentur",
  label: "Arbeitsagentur",
  unavailable() {
    return process.env.ARBEITSAGENTUR_ENABLED === "false" ? "turned off in .env" : undefined;
  },
  async search(query, _ctx, signal) {
    const params = new URLSearchParams({
      was: query.keywords,
      size: "25",
      page: String(query.page ?? 1),
    });
    if (query.location) params.set("wo", query.location);
    if (query.radius) params.set("umkreis", String(query.radius));

    const headers = { "X-API-Key": CLIENT_ID, Accept: "application/json" };
    let data: BaResponse;
    try {
      data = await fetchJson<BaResponse>(`${BASE}/pc/v6/jobs?${params}`, { headers, signal });
    } catch (err) {
      if (signal.aborted) throw err;
      // Older path, still served by the app backend.
      data = await fetchJson<BaResponse>(`${BASE}/pc/v4/app/jobs?${params}`, { headers, signal });
    }

    const jobs: Job[] = (data.stellenangebote ?? []).flatMap((j) => {
      const ref = j.refnr ?? j.referenznummer;
      if (!ref) return [];
      const place = [j.arbeitsort?.plz, j.arbeitsort?.ort].filter(Boolean).join(" ");
      return [
        {
          id: `ba-${ref}`,
          title: j.titel ?? j.beruf ?? "Stellenangebot",
          company: j.arbeitgeber,
          location: place || j.arbeitsort?.region,
          published: isoDate(j.aktuelleVeroeffentlichungsdatum),
          url: j.externeUrl || `https://www.arbeitsagentur.de/jobsuche/jobdetail/${encodeURIComponent(ref)}`,
          source: "arbeitsagentur" as const,
        },
      ];
    });
    return { jobs, total: data.maxErgebnisse !== undefined ? Number(data.maxErgebnisse) : undefined };
  },
};
