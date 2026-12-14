# joestar

One search page for German job listings and remote jobs. A search goes to several job sources at once, and the results are merged into one list with duplicates folded together. Every result links to the original ad.

| Source | Key needed | Notes |
| --- | --- | --- |
| Bundesagentur für Arbeit | No | Uses the community-documented [Jobsuche backend](https://github.com/bundesAPI/jobsuche-api). Not an official open API: fine for private use, but ask the BA for permission before running a public site. |
| Jooble | Yes, free | Request a key at <https://de.jooble.org/api/about> |
| Careerjet | Yes, free | Publisher key, see <https://www.careerjet.im/partners/api> |
| Adzuna | Yes, free for evaluation | <https://developer.adzuna.com>. A product that earns money needs a licence. |
| [Arbeitnow](https://www.arbeitnow.com/blog/job-board-api) | No | German and EU jobs from company career sites. The API has no search, so the newest few hundred jobs are loaded once an hour and searched locally (remote jobs match any location; radius is ignored). Pages showing the jobs must link back to Arbeitnow. Commercial use needs a paid deal. |
| [Himalayas](https://himalayas.app/docs/remote-jobs-api) | No (optional free key for higher limits) | Remote jobs open to people in Germany, including worldwide ones. Must show Himalayas as the source with a link, and must not pass the jobs on to other job boards or Google Jobs. |

## Filters

Besides Remote only, a search can ask for a minimum yearly salary, a posting date (last 24 hours, 7 or 30 days), full or part time, and words to leave out (comma-separated, matched in title, company and snippet). Each filter goes to a source's own API where it has one, and is checked on our side for everything else:

| Source | Salary | Posted | Hours | Leave out |
| --- | --- | --- | --- | --- |
| Arbeitsagentur | ours | `veroeffentlichtseit` | `arbeitszeit` (ours when Remote only is on) | ours; `zeitarbeit=false` for words like Zeitarbeit |
| Adzuna | `salary_min` | `max_days_old` | `full_time` / `part_time` | `what_exclude` |
| Careerjet | ours | ours | `work_hours` | ours |
| Himalayas | ours (euro salaries only) | ours | `employment_type` | ours |
| Jooble, Arbeitnow | ours | ours | ours | ours |

Monthly, hourly and other pay is turned into a yearly figure to compare with the minimum. A job that doesn't state a filtered detail (no salary, no date, no hours) is kept and marked, and the page says how many there are; "Hide jobs that don't say" leaves them out. The page also says how many jobs each filter hid.

Sources without a key are skipped, so the site works with the Arbeitsagentur, Arbeitnow and Himalayas from the start.

## Run it locally

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
cp .env.example .env.local   # then add the keys you have
npm run dev
```

Open <http://localhost:3000>.

For a faster production build: `npm run build && npm start`.

## How it works

- `lib/sources/*`: one connector per source, each mapping that source's answer to the shared `Job` shape in `lib/types.ts`.
- `lib/search.ts`: calls all sources in parallel, gives each a timeout (6 s by default), and caches each source's answer in memory for 15 minutes.
- `lib/merge.ts`: interleaves the sources' lists so each source's own ranking is kept, and folds jobs with the same title, company and city into one, keeping a link to the job on each source ("Open on …").
- `app/api/search/route.ts`: the search endpoint, `GET /api/search?q=…&where=…&radius=…&sort=relevance|date&page=…`.
- `app/page.tsx`: the search page.

## Checks

```bash
npm test          # unit tests
npm run typecheck
```
