/** Working hours. "both" means the ad offers full or part time. */
export type Hours = "full" | "part" | "both";

export type SourceId = "arbeitsagentur" | "jooble" | "careerjet" | "adzuna" | "arbeitnow" | "himalayas";

/** One job ad, in the same shape whatever source it came from. */
export interface Job {
  id: string;
  title: string;
  company?: string;
  location?: string;
  salary?: string;
  snippet?: string;
  /** ISO date (YYYY-MM-DD) when known. */
  published?: string;
  /** Link to the original ad. Results always link out. */
  url: string;
  source: SourceId;
  /** True when the job can be done remotely, if the source says so. */
  remote?: boolean;
  /** Pay in gross euros per year, when the source gives an amount in euros. */
  salaryYearly?: { min: number; max: number };
  /** Full or part time, when the source says so. */
  hours?: Hours;
  /** Filtered details this job doesn't state, so the filter couldn't be checked. */
  unstated?: ("salary" | "date" | "hours")[];
  /** The same job on other sources, with the link to it there. */
  alsoOn?: { source: SourceId; url: string }[];
}

export interface SearchQuery {
  keywords: string;
  location: string;
  /** Radius in km around the location. */
  radius?: number;
  page?: number;
  /** Only jobs that can be done remotely. */
  remote?: boolean;
  /** Minimum pay in gross euros per year. */
  minSalary?: number;
  /** Only jobs posted in the last this many days. */
  maxAgeDays?: number;
  /** Only full-time or only part-time jobs. */
  hours?: "full" | "part";
  /** Lower-case terms; jobs whose title, company or snippet contains one are left out. */
  exclude?: string[];
  /** Hide jobs that don't state a filtered detail (salary, date, hours) instead of marking them. */
  strict?: boolean;
}

/** What a request to the search needs to know about the person searching. */
export interface RequestContext {
  userIp: string;
  userAgent: string;
}

export interface SourceResult {
  source: SourceId;
  jobs: Job[];
  total?: number;
  error?: string;
  skipped?: string;
  /** Jobs the filters left out of this source's page. */
  hidden?: number;
  ms: number;
}

export interface Source {
  id: SourceId;
  label: string;
  /** Returns a reason when the source can't be used, e.g. a missing API key. */
  unavailable(): string | undefined;
  /** Whether the source can limit a search to remote jobs. Others are skipped for remote-only searches. */
  remoteFilter?: boolean;
  search(query: SearchQuery, ctx: RequestContext, signal: AbortSignal): Promise<{ jobs: Job[]; total?: number }>;
}
