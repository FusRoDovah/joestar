import type { Job, Source } from "../types";
import { fetchJson, isoDate } from "../http";
import { yearlySalary } from "../filters";

// Community-documented backend of the Arbeitsagentur job search app:
// https://github.com/bundesAPI/jobsuche-api
// Not an official open API. The BA terms ban unauthorised interface use,
// so get the BA's permission before running this on a public site.
const BASE = "https://rest.arbeitsagentur.de/jobboerse/jobsuche-service";
const CLIENT_ID = "jobboerse-jobsuche";

// The v6 search answers with `ergebnisliste` and new field names; the older
// v4 app path answers with `stellenangebote`. Both shapes are read below.
interface BaJob {
  // v6
  referenznummer?: string;
  stellenangebotsTitel?: string;
  firma?: string;
  stellenlokationen?: { adresse?: { ort?: string; plz?: string | number; region?: string } }[];
  datumErsteVeroeffentlichung?: string;
  externeURL?: string | null;
  gehaltsspanneVon?: number;
  gehaltsspanneBis?: number;
  // v4
  refnr?: string;
  titel?: string;
  beruf?: string;
  arbeitgeber?: string;
  aktuelleVeroeffentlichungsdatum?: string;
  arbeitsort?: { ort?: string; plz?: string | number; region?: string };
  externeUrl?: string | null;
}

interface BaResponse {
  ergebnisliste?: BaJob[];
  stellenangebote?: BaJob[];
  maxErgebnisse?: string | number;
}

/** Exclude terms that mean temp agency work. */
const ZEITARBEIT = /zeitarbeit|leiharbeit|arbeitnehmerüberlassung|personaldienstleist|personalvermittl/;

const euro = (n: number) => `${Math.round(n).toLocaleString("de-DE")} €`;

function location(j: BaJob): string | undefined {
  if (j.stellenlokationen?.length) {
    const places = [...new Set(j.stellenlokationen.map((l) => l.adresse?.ort).filter(Boolean))];
    if (places.length) return places.slice(0, 2).join(" / ") + (places.length > 2 ? " …" : "");
  }
  const place = [j.arbeitsort?.plz, j.arbeitsort?.ort].filter(Boolean).join(" ");
  return place || j.arbeitsort?.region;
}

function salary(j: BaJob): string | undefined {
  const { gehaltsspanneVon: min, gehaltsspanneBis: max } = j;
  if (min && max && min !== max) return `${euro(min)} – ${euro(max)}`;
  if (min || max) return euro((min || max)!);
  return undefined;
}

export const arbeitsagentur: Source = {
  id: "arbeitsagentur",
  label: "Arbeitsagentur",
  remoteFilter: true,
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
    // Working time: vz = Vollzeit, tz = Teilzeit, ho = Heim-/Telearbeit (home office).
    // Several values mean "any of them", so full or part time can't be combined
    // with home office; then the hours are checked on our side instead.
    const nativeHours = query.hours && !query.remote;
    if (query.remote) params.set("arbeitszeit", "ho");
    else if (query.hours) params.set("arbeitszeit", query.hours === "full" ? "vz" : "tz");
    // Days since the ad was published (0 to 100).
    if (query.maxAgeDays) params.set("veroeffentlichtseit", String(Math.min(query.maxAgeDays, 100)));
    // The BA can leave out temp agency jobs itself.
    if (query.exclude?.some((t) => ZEITARBEIT.test(t))) params.set("zeitarbeit", "false");

    const headers = { "X-API-Key": CLIENT_ID, Accept: "application/json" };
    let data: BaResponse;
    try {
      data = await fetchJson<BaResponse>(`${BASE}/pc/v6/jobs?${params}`, { headers, signal });
    } catch (err) {
      if (signal.aborted) throw err;
      // Older path, still served by the app backend.
      data = await fetchJson<BaResponse>(`${BASE}/pc/v4/app/jobs?${params}`, { headers, signal });
    }

    // A search with no hits leaves the list out entirely.
    const list = data.ergebnisliste ?? data.stellenangebote ?? [];
    const jobs: Job[] = list.flatMap((j) => {
      const ref = j.referenznummer ?? j.refnr;
      if (!ref) return [];
      return [
        {
          id: `ba-${ref}`,
          title: j.stellenangebotsTitel ?? j.titel ?? j.beruf ?? "Stellenangebot",
          company: j.firma ?? j.arbeitgeber,
          location: location(j),
          salary: salary(j),
          salaryYearly: yearlySalary(j.gehaltsspanneVon, j.gehaltsspanneBis),
          hours: nativeHours ? query.hours : undefined,
          published: isoDate(j.datumErsteVeroeffentlichung ?? j.aktuelleVeroeffentlichungsdatum),
          url:
            j.externeURL ||
            j.externeUrl ||
            `https://www.arbeitsagentur.de/jobsuche/jobdetail/${encodeURIComponent(ref)}`,
          source: "arbeitsagentur" as const,
          remote: query.remote || undefined,
        },
      ];
    });
    return { jobs, total: data.maxErgebnisse !== undefined ? Number(data.maxErgebnisse) : undefined };
  },
};
