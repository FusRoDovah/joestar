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
