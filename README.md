# Housing & Economic Data

Status: Active | Next: after a few weeks of visits, read the traffic in Vercel Web Analytics (turned on 2026-12-17, script tag in the three web/ index.html pages) to size an Amplify Montreal move; after the 2027-01-12 housing-economic-wrreb-monthly run, check logs/wrreb-*.log shows r/16 finished without a CREA alert (the yearless MLS_HPI_DEC15-EN.zip name already worked on a manual run 2026-12-16, which loaded November 2026; if CREA has posted its January release by then, it should load December); confirm the CBA arrears lines advance to October 2026 when CBA posts it (late Dec; September arrived in the 2026-11-30 refresh) | Blocked: none | Updated: 2026-12-22

A multi-tab static website of Canadian housing & economic data, built for a commercial real-estate appraiser — CMHC rental market, housing starts, secondary rental, census housing & demographics, affordability, Manitoba rent control, and market indicators — with copy-to-Word, Excel (.xlsx), and PNG exports for appraisal reports. The **Rental Charts** tab shows interactive line charts of CMHC rental and vacancy data, filterable by geography (Province / CMA / CSD / Survey Zone / Neighbourhood), dwelling type (Apartment / Row / All), and a breakdown dimension (Bedroom Type / Year of Construction / Structure Size / Rent Ranges).

**Map views.** Several tabs render self-hosted choropleth maps (Observable Plot; no external tiles, so the strict CSP and PNG/Word export stay intact): municipality choropleths on **Affordability**, **Census Profile**, and **Housing Stock** (shaded by a chosen metric; click a municipality to select it), and a survey-zone / neighbourhood picker map on **Rental Charts**. Boundary GeoJSON is built by `r/20_build_boundaries.R` (StatsCan cartographic boundaries) and `r/21_build_cmhc_zone_boundaries.R` (CMHC survey geographies) and committed under `web/public/data/geo/`, so the running site fetches static files and a fresh clone needs no boundary rebuild.

**Geographic coverage.** Manitoba, Saskatchewan, Alberta and British Columbia carry **full** detail — every level (province, CMA/CA, survey zone, neighbourhood, and municipality/CSD). Manitoba has the deepest history (rental data back to 1990); the other three cover the most recent 15 years. Every other province/territory includes its **major centres** (province + CMA/CA level) for a rolling recent window. The rental/starts geography list is config-driven in `r/lib/cmhc_helpers.R` (the `PROVINCES` table, `detail = full | basic`); CMA/CA UIDs are derived from the `cmhc` package's translation table. Each `geographies.json` item carries a `prov` code, which drives the Rental Charts **province-first filter** (Province → Level → Area, scoped to one province at a time).

## Tabs

The header carries two top-level groups, each with its own bar of category
menus below it (`web/src/nav-menus.js`; each menu's trigger names the tab open
under it, and every tab keeps its `#hash` link):

- **Housing & Economic Data** (public; the landing view):
  **Rental** (Rental Charts, Rental Tables, Compare Areas, Secondary Rental, RTB (MB)) ·
  **Housing** (Housing Starts, Housing Stock, Affordability) ·
  **Economy & People** (Census Profile, Current Snapshot, Market Indicators, Construction Cost,
  Commercial Leasing, Agriculture). Construction Cost and Commercial Leasing are catalog groups
  tagged `tab` (rendered by `web/src/cost-lease-tabs.js`, still tiled on the Snapshot via
  `inSnapshot`), each with an indexing tool: a cost or rent from a year/quarter brought to the
  latest quarter. Winnipeg BCPI starts 2017Q1, so earlier years chain onto a proxy (NHPI
  house-only for residential; a chosen 15-CMA / Calgary / Edmonton / Prairie BCPI for
  non-residential); Winnipeg CRSPI chains onto Canada CRSPI before 2019, shown beside CPI.
- **Local Data** (tabs whose data comes from folders on the viewer's disk):
  Cap Rates · Cap Rates vs Interest · Market Discount Rates ·
  **Multifamily** (Yardi Rental, Rentals.ca, Rent Comparison by Source, Rental Dashboard) ·
  **Commercial** (Johnson Report, Altus Costs, Brokerage Reports) · Commercial Dashboard ·
  FCC Farmland · MLS® HPI · Parade of Homes · Zoning. Stand-alone tabs sit on the bar as plain `cmhc-tab` buttons.
  Market Discount Rates is the exception: its figures are published, so they
  ship with the site. The Folders tab opens with a "New here?" note for public
  visitors, and the Local Data link lands there until a folder is linked.
  The bar shows only the tabs that have something to read (`web/src/local-tabs.js`):
  a linked folder, a folder chosen on the tab, or data already held. Folders and
  Market Discount Rates always show, and so does every tab in browsers that cannot
  keep a linked folder. A link to a hidden tab opens Folders and names the folder.

The header shows the deployed commit and build time after the Local Data link
(`web/src/lib/buildStamp.js`, the same file as the two parcel-search sites).
Data refreshes redeploy the site, so they move the stamp too.

To add a tab, put its `tab-btn-*` button in the right menu panel in
`web/index.html` and list it in `setupTabs` (and `TAB_GROUP` if it is Local Data)
in `web/src/main.js`.

The Local Data folders all live in one Dropbox folder shared with colleagues,
**AppMarketData** (Jason's copy: `D:\Dropbox\SharedInfo\AppMarketData`), holding
`BrokerageReports`, `CapRates`, `CommercialAvailability`, `JohnsonReport`, `RentalData`, `RentalDashboard`,
`Zoning` and `SalesData` (the last read by the two parcel-search sites). Each tab accepts
its own subfolder or `AppMarketData` itself: `web/src/app-market-data.js`
(`resolveAppFolder`) steps down to the tab's subfolder before the handle is
saved, and `filterAppFiles` does the same for the folder-`<input>` fallback.

One pick connects every tab: the strip under the Local Data menu bar
(`web/src/market-data-bar.js`, logic in `web/src/market-data.js`) saves a
handle to `AppMarketData`, or to any folder holding some of its subfolders,
and fills each tab from it. A tab with no saved folder gets its subfolder
saved, and an empty tab gets it imported. A folder picked on the tab itself
wins, and a tab that already holds data is left to its own update check.
Several folders can be connected, for colleagues shared only some subfolders,
which Dropbox puts at the top of their Dropbox. On later visits Chrome needs
one "Allow" on the connected folder, which covers everything inside it. Open
tabs and the two dashboards reload through `web/src/market-data-channel.js`
(a BroadcastChannel). `SalesData` is not in `SOURCES` and is never opened.
On every page load (and when the window regains focus) the strip also checks
each tab's folder, including folders picked on the tab itself, against what
the tab last read. A tab whose folder holds a newer file gets an amber dot on
its button, its menu and the Local Data header link, and a line in the
strip's list. Opening the tab loads the file (the dashboards need Reload
folder), and the dot clears once the tab holds it. A folder still waiting for
Chrome's "Allow" cannot be checked until it is re-opened.
A new folder-backed tab needs a `SOURCES` entry, a `TAB_SOURCES` entry in
`web/src/local-tabs.js`, a `saveDirectory` export on
its store, and an `onSourcesUpdated` listener.
`TAB_GROUP` in `web/src/main.js` says which tabs belong to Local Data; every
other tab is Housing.

| Tab | What it shows | Pipeline |
|---|---|---|
| Rental Charts | CMHC Rms line charts (5 metrics) + survey-zone picker map | `r/01`–`r/04`, `r/21` |
| Rental Tables | Appraisal-ready vacancy / median-rent pivot tables + bar charts | `r/03` |
| Compare Areas | Multi-area time series within one province | `r/03` |
| Secondary Rental | CMHC Srms (condo / secondary) for surveyed centres | `r/06` |
| Housing Starts | CMHC Scss starts / completions | `r/05` |
| Housing Stock | Census dwelling type / age / condition + choropleth map | `r/07`–`r/10`, `r/12b`, `r/20` |
| Census Profile | Population & dwelling trends + annual estimates + demographics + community-profile narrative + choropleth map | `r/12`, `r/12b`, `r/20`, `r/26`, `r/27`, `r/29`, `r/30`, `r/31`, `r/32` (run-once); `r/23` (monthly) |
| Affordability | Royal-LePage-style affordability factor + choropleth map. Purchase factors need the CREA HPI from Local Data | `r/18`, census, `r/20`; CREA HPI from `r/16` (local) |
| Current Snapshot / Market Indicators | BoC / StatsCan / OSB economic indicators, incl. CPI inflation (headline, core, shelter, annual average), (Cap vs Interest moved to its own Local Data tab) | `r/10`,`r/11`,`r/13`,`r/14`,`r/17` |
| Cap Rates vs Interest | The Cap vs Interest chart — BoC overnight target and GoC yields with Winnipeg cap-rate overlays from the Cap Rates tab's local data (Local Data group) | BoC shard + `Cap-Rates` project |
| Market Discount Rates | Canada's market risk-free rate, market risk premium and required return to equity from Pablo Fernandez's annual surveys (2010 on; RF and Km from 2017, plus 2013 and 2015): headline tiles for the last year in range, the workbook's table, line and stacked-bar charts (Local Data group, but the data ships with the site in `web/public/data/economy/market_discount_rates.json`). After a new survey, add its row to `Market Risk Premium Survey Chart.xlsx` beside the study PDFs and run the script, which cross-checks the newest PDF and records each study's title/authors/date. Below that, a "Comparison to other investments" section: growth of $100 in XIC (S&P/TSX total return), ZFL (long federal bonds) and CPI over an adjustable window (effective date, years back), a summary table, and an auto-written discount-rate narrative (Copy / Word) citing the newest survey and Steinbach / Access Credit Union 5-year GIC rates — refreshed weekly | `scripts/market_discount_rates.py`; `r/28` (weekly, refresh-indicators) |
| Rental Dashboard | The Manitoba Rental Explorer (weekly rental-listing scrape: filters, map, analysis, exports), reading `SharedInfo\AppMarketData\AppMarketData-Internal\RentalDashboard` — a same-origin sub-app in `web/rental/` shown in the tab (Local Data group) | `RentalDashboard` project |
| Commercial Dashboard | The Commercial Availability Explorer (brokerage availability tracker: filters, map, summary, flyers), reading `SharedInfo\AppMarketData\AppMarketData-Internal\CommercialAvailability` — a same-origin sub-app in `web/commercial/` (Local Data group) | `Commercial-Availability` project |
| Agriculture | Farm cash / farmland value / crop, livestock & supply-managed prices / input costs / farm structure (consolidation) + within-province CCS choropleth; sidebar checks any mix of MB/SK/AB/BC plus Canada (on by default; every chart follows) and sets the year range | catalog + `r/11`,`r/14`; `r/20`,`r/24` (run-once map) |
| RTB (MB) | Manitoba rent-increase guideline history + CPI overlay | `r/19` |
| Johnson Report | Winnipeg commercial vacancy, lease rates and sales summaries from The Johnson Report, read from a folder on the user's own disk (nothing published) | `Johnson-Report/ingest/parse_johnson.py` (separate project) |
| Brokerage Reports | Winnipeg office, industrial, retail and hotel figures (vacancy / availability, asking rents, absorption, supply, construction; hotel occupancy, ADR, RevPAR) as published in Capital Group, Colliers, CBRE, CBRE Hotels and Avison Young market reports, one line per publisher, never averaged; plus Newmark V&A's Canadian investment rates (discount rate / IRR, reversion and terminal cap, going-in cap, rent and expense growth for Calgary, Edmonton, Montreal, Toronto, Vancouver and the Canada average, 2021 to mid-2025; overall cap rates from 2006 and investor momentum ratios from its Canadian Investment Trends Survey) — Newmark has no Winnipeg coverage; read from a folder on the user's own disk | `Brokerage-Reports/ingest/parse_brokerage.py` (separate project) |
| Cap Rates | Winnipeg cap-rate ranges by property type and class (Colliers, CBRE, Cushman & Wakefield), quarterly, read from a folder on the user's own disk | `Cap-Rates/ingest/parse_cap_rates.py` (separate project) |
| Zoning | Appraisal zoning narratives per municipality and zone (intent, permitted uses chosen by the appraiser, bulk requirements) with the full use lists and bulk table cited to PDF pages, a live by-law currency check against Manitoba Zoning By-Laws open data, Copy / Word export; read from `SharedInfo\AppMarketData\AppMarketData-Internal\Zoning` on the user's own disk (shared only with chosen users; nothing published) | `zoning-narrative/R/export.R` (separate project) |
| Neighbourhood (Expt) | Pre-written neighbourhood and community narratives in two layers — Winnipeg neighbourhood cluster → neighbourhood, and Manitoba municipality → community (Blumenort, Kleefeld …, from the town and village map sheets) — one editable box per section, Copy / Word; saved edits go back into the folder's `edits/` subfolder for everyone using it; read from `SharedInfo\AppMarketData\AppMarketData-Internal\Neighbourhood` (nothing published) | `r/27`, `r/33`, then `web/scripts/build-neighbourhood.mjs` (see below) |
| Parade of Homes | Winnipeg (and all-Manitoba) new-home listings distilled from MHBA Parade of Homes magazines, 2012–present: median base price, $/sq ft by style, home size, upgrade spend and a Parade-vs-CPI index chart, with nominal / real dollar and scope toggles. Local Data: read from `AppMarketData-External\ParadeOfHomes\parade_of_homes.json` on the viewer's disk (nothing shipped with the site); see [`docs/parade-of-homes.md`](docs/parade-of-homes.md). | `Parade-Of-Homes` project (`run_pipeline.sh` → `publish_shared.py`) |
| MB Economic Update | Auto narrative report (economy + HPI + outlook) — **parked, hidden from the nav** (see Parked features). WRREB and CREA HPI figures are Local Data only (see below) | `r/15`; CREA HPI from `r/16` and WRREB from `r/16b` (both local) |

The Tables tab generates appraisal-ready comparison tables (vacancy / median rent by bedroom type, rent range, year built) with copy-to-clipboard (rich HTML for pasting into Word), Word (.docx), and Excel (.xlsx) export — this replaces the retired CMHC-VacancyMedianRents Shiny tool. It is **province-scoped** (pick a province — always the first row, default Manitoba — then the second–fourth areas are centres within it; no cross-province comparison), and each table has a grouped-bar chart card beside it (same chrome as the Rental Charts cards — title, subtitle, right-side legend, Download PNG). The **Compare Areas** tab is the multi-area counterpart to Rental Charts: it overlays several areas *within one province* as time-series lines for a fixed breakdown category (e.g. pre-1960 stock across MB centres), with a matching areas × years table beside each chart — one chart+table pair per metric (median rent, average rent, vacancy, avg rent change). The pipeline also pulls the Secondary Rental Market Survey (Srms — condo rental data) into `web/public/data/secondary.json`, replacing the retired "CMHC Rental Data Scrape" project. Both retired projects are archived under `$Projects in Progress\old projects maybe`.

### Cap Rates vs Interest (Local Data)

The **Cap Rates vs Interest** tab (formerly the first section of Market Indicators) puts the BoC overnight target and the 5- and
10-year Government of Canada yields on one axis with average commercial cap rates by property
type, so the risk premium between them is visible directly. It is the web version of the
`IntChartALL` / `IntChartO` / `IntChartMF` family from the "Interest Rate Charts" Quarto project
(`D:\Dropbox\Appraisal\RProjects\appraisal-templates\$ Interest Rate Charts`), collapsed into one
card whose overlays are chosen with checkboxes instead of being baked into fifteen PNGs — the
checkboxes and the CSV picker sit in the column beside the chart, not above it. It follows the
tab's existing date range, and both halves are resampled to monthly means so the daily rate
series and the quarterly cap rates share x-values.

**No cap-rate data ships with the site.** The rate lines come from the committed BoC shard;
the cap rates are the same local data the **Cap Rates** tab reads — `cap_rates.json` from the
firm's `SharedInfo\AppMarketData\AppMarketData-External\CapRates` folder, held in this browser's IndexedDB by
`cap-rates-store.js` — so picking that folder once on the Cap Rates tab serves both tabs and
there is one cap-rate source to maintain. (The earlier separate Colliers CSV upload here is
gone.) The section has a firm picker — Colliers by default, or CBRE, Cushman & Wakefield, or
the average of all three — and one overlay per property type (Multi-Family, Office,
Industrial, Retail on by default; Hotel and Self Storage available), each the mean of that
firm's published class mid-points for the quarter, with Office covering all four
downtown/suburban classes. The section listens for the Cap Rates tab's
`hed:cap-rates-updated` event so a fresh import shows without a reload. Because the section
is not shard-backed it is rendered by its own module rather than the catalog loop;
`cap_vs_interest` appears in `displayGroups` only so the sidebar toggle and jump link pick it
up.

### Neighbourhood (Expt) (Local Data)

Two drop-downs: an **area** (a Winnipeg neighbourhood cluster, or a Manitoba
municipality) whose overview always shows, and an optional **neighbourhood or
community** inside it, shown above the overview. Overviews and Winnipeg
neighbourhoods are the Census Profile narrative (same code, same data,
benchmarks Winnipeg CMA + Manitoba); municipality overviews add a
"Communities" sentence. Communities get their own write-up from
`web/src/community-narrative.js`: location against the municipality's main
town and Winnipeg, highways, 2016–2021 growth and seasonal dwellings when the
community is a census designated place or population centre, OpenStreetMap
facilities (schools, health care, churches, halls, rinks, stores, fuel …) and
the service centre residents rely on (the census population centre of 1,000+
with the lowest distance ÷ √population, Winnipeg excluded).

Each community also gets a **service level** — the Census Profile checklist's
rule (`web/src/service-tier.js`: grocery store, bank or credit union, medical
clinic and a school to Grade 12 = full-service; plus a hospital and 5,000+
people = regional centre; some = limited; none = minimal) ticked from the data:
OpenStreetMap for grocery and bank, OpenStreetMap plus Statistics Canada's
Open Database of Healthcare Facilities (ODHF) for clinics and hospitals (a
hospital counts as the clinic), and Manitoba Education's "Schools in Manitoba" directory for Grade 12
(`r/lib/mb_schools.R`: public division and First Nations schools by mailing
town; independent and colony schools left out). It leads the facilities
paragraph, shows as a badge and in the community drop-down, and "Supporting
figures" lists what was and wasn't found. OpenStreetMap misses some clinics
and credit unions, so a level can read low — check it. Known gaps are fixed by
hand in `web/scripts/data/mb_community_corrections.csv` (community, CSD,
facility key, add/remove), which the build applies and the table cites as
"Local correction" (the build lists any the data now covers, safe to delete). Town, village and city overviews (Niverville, Steinbach)
get the same level from their own community record, in their "Services and
amenities" paragraph, as a badge and in Supporting figures.

Commuting is only published by municipality, so when most of a
municipality's workers leave it (2021 Census place of work), each of its
communities gets a "Commuting" paragraph borrowing that pattern — mainly to
the nearby service centre or to Winnipeg (within 60 km) — and a place-of-work
table.

Build (run-once; re-run when the census, OSM or the map-sheet list changes):

```
Rscript r/27_build_csd_highways.R          # main towns + highways
Rscript r/33_build_mb_communities.R        # → web/scripts/data/mb_communities.json
npm --prefix web run data:neighbourhood    # → AppMarketData-Internal\Neighbourhood\neighbourhood.json
```

r/33 reads the community list from the map PDFs in
`D:\Dropbox\Appraisal\Maps\$Town and Village Maps 2026` (override with
`COMMUNITY_MAPS_DIR`), geocodes each name with the Canadian Geographical Names
Database (OpenStreetMap as fallback), and when two Manitoba settlements share a
name picks the one in the municipality the sheet's title block names
("R. M. OF HANOVER"). Names still ambiguous carry a red "Verify" banner in the
tab. Caches under `r/lib/cache/geo/` (CGNDB lookups, Overpass facilities,
StatCan tables). The build script takes an output folder argument or
`NEIGHBOURHOOD_OUT`.

Edits: each write-up's changed sections are saved as one small JSON file in
`Neighbourhood\edits\` (written through the browser's folder access, which
asks for write permission on the first save; Chrome / Edge only). The file
keeps the generated text it replaced, so after a rebuild the tab flags edits
whose underlying text has since changed ("Reviewed — but the generated text has
changed since") and shows the new text for comparison. Rebuilding never
touches `edits/`.

### Rental Dashboard and Commercial Dashboard (sub-apps)

The Manitoba Rental Explorer and the Commercial Availability Explorer, formerly
their own Vercel sites, live in this project as two more pages — `web/rental/`
and `web/commercial/` (each with its own `index.html`, `src/`, tests and
README, copied from their source projects' `web/` folders) — built by the same
Vite config (`build.rollupOptions.input`) and shown inside their Local Data
tabs in an iframe. **Same origin** is the point: the folder picker and
IndexedDB work inside the frame exactly as they did standalone, and the
viewer connects the same `SharedInfo\AppMarketData\AppMarketData-Internal\RentalDashboard` /
`CommercialAvailability` folders. The frame's `src` is set on the tab's first
visit so the map stack (MapLibre + Protomaps + pmtiles, ~900 kB) is not
fetched until asked.

Their static assets moved under `web/public/rental/data/`,
`web/public/commercial/data/` (the two apps' boundary GeoJSONs differ, so
they are kept apart) and the shared `web/public/basemap-sprites/`. The CSP in
`vercel.json` gained the basemap hosts (`pub-…r2.dev`, `demotiles.maplibre.org`),
`worker-src blob:` for MapLibre's tile worker, `frame-src 'self' blob:` and
`frame-ancestors 'self'` (with `X-Frame-Options: SAMEORIGIN`) for the frames.
`npm run test:subapps` runs their `node --test` suites; `npm run lint` covers
their sources. Their pipelines (`RentalDashboard`, `Commercial-Availability`)
are unchanged and still publish to the shared folders. When updating a sub-app,
edit it here; the source projects' `web/` folders are now the historical copy.

### Chart captions and the Company name

Every indicator chart (Market Indicators, Agriculture, Cap vs Interest) carries its source in
the **subtitle** and the **company name** in the caption under the figure, the way the reference
appraisal chart does — so a chart pasted into a report is attributable on sight. The header box
is the only place the name is set; it is saved per browser as it is typed (`firmName` in the
shared prefs, `web/src/firm.js`) and read back on the next visit, so it only has to be entered
once. Every open card and the PNG each one exports pick it up live. It starts empty — an unset
field signs nothing — and clearing it goes back to unsigned charts. The CMHC-sourced cards (Rental Charts, Tables, Starts, Housing Stock, Compare
Areas) keep `Source: CMHC` in the caption, where the licence attribution has always been.

Built as a Vite + vanilla JS static site, with an R-based data pipeline. Deployed to Vercel from this GitHub repo.

## Parked features

Features that are built and kept current, but deliberately out of the navigation. Nothing
here is deprecated — each is a candidate to finish and re-expose, and each keeps refreshing
on the scheduled workflows so it does not rot while parked.

| Feature | State | How to bring it back |
|---|---|---|
| **MB Economic Update** tab | Hidden from the nav since 2026-08 (also hidden 2026-06, revived 2026-07). The panel, `web/src/economic-update.js`, and the `r/15` + `r/16` pipeline are all intact and still refreshing; the tab is still reachable directly at `#economic`. | Delete the `hidden` attribute on `#tab-btn-economic` in `web/index.html`. |

The MB Economic Update tab generates an automatic narrative report — StatsCan economy
indicators, the CREA HPI benchmark, and a manual outlook section — and is a likely candidate
for future build-out rather than removal.

## Architecture

- `r/` — R pipeline (uses the [`cmhc`](https://github.com/mountainMath/cmhc) package by mountainMath) that produces long-form JSON shards under `web/public/data/`.
- `web/` — Vite static site (vanilla JS + Tailwind v4 + [Observable Plot](https://observablehq.com/plot/)).
- `vercel.json` — points Vercel at the Vite build, and rewrites `/gh-data/*` to the shard proxy.
- `api/gh-data.js` — edge proxy that fetches shards from the data repo (below) with Vercel's edge cache in front of raw.githubusercontent.
- `.github/workflows/refresh-data.yml` — monthly cron that re-runs the R pipeline, publishes shards, and commits refreshed JSON.

### The shards live in a second repo

The per-geography CMHC shards — `series/` (Rms) and `starts/` (Scss), ~401 MB
across 1,340 files — are **not** in this repo. They live in
[housing-economic-shards](https://github.com/jayschellenberg/housing-economic-shards)
and are fetched at runtime through `/gh-data/...`.

Why: Vercel stores the full build output of every retained deployment
separately, with no de-duplication between deployments. With the shards here,
Vite copied all 401 MB into `dist/` on every build, so changing a single shard
cost another ~425 MB of deployment storage. This project alone was ~25 GB of the
team's 36 GB. Moving them took the build output to ~25 MB.

`web/src/shards.js` pins the exact commit the app reads. **Pushing shards does
nothing until that pin moves** — which is the point: production is never exposed
to a half-pushed tree, and a bad refresh is rolled back by restoring the previous
SHA rather than by re-uploading data. `refresh-data.yml` publishes and bumps the
pin automatically; it needs a `SHARDS_TOKEN` secret (a PAT with `contents: write`
on the shards repo) and fails loudly if the shards changed and no token is set.

The rest of `web/public/data/` — indicators, housing, economy, geo, the manifests,
~24 MB — deliberately stays here: several parts are read before first paint, so
the extra hop would not pay for itself.

## Local development

```pwsh
# 1. Install web dependencies
cd web
npm install

# 2. Pull CMHC data and build JSON shards (one-time / on refresh)
cd ..
npm --prefix web run data:all

# 3. Dev server
npm --prefix web run dev
```

Open the URL Vite prints (usually http://localhost:5173).

## Refresh data

Three options:

1. Wait for the scheduled GitHub Actions runs (see schedule below).
2. `gh workflow run refresh-data.yml` (full CMHC refresh) or
   `gh workflow run refresh-indicators.yml` (indicators only) to trigger
   manually.
3. Local: `npm --prefix web run data:all && git add web/public/data && git commit -m "data: refresh" && git push`.

   Note that this publishes everything **except** the `series/` and `starts/`
   shards, which are gitignored here and live in the data repo (see
   Architecture above). To publish those by hand: copy `web/public/data/series`
   and `web/public/data/starts` into a checkout of `housing-economic-shards`,
   commit and push, then set `SHARDS_REVISION` in `web/src/shards.js` to the new
   commit SHA and push here. Until that pin moves, production keeps serving the
   previous shards.

### WRREB market figures (local, internal only)

The MB Economic Update's Winnipeg resale figures (MLS® sales, active listings,
detached / attached / condominium average prices, each vs the prior year and
the 5-year average) come from the Winnipeg Regional Real Estate Board's
monthly release. WRREB's website terms allow private, non-commercial use only,
ban scraping into a database and forbid publishing the data in any form, so
**the site does not ship them** and the GitHub workflows do not scrape them.

- `r/16b_scrape_wrreb.R` runs on Jason's PC only (it refuses to run when
  `GITHUB_ACTIONS` or `CI` is set). It reads the latest release PDF and writes
  `wrreb_market.json` to `<Dropbox>\SharedInfo\AppMarketData\AppMarketData-Internal\WRREBMarket\`
  (Dropbox root found from the script's own path; `--out` overrides). A failed
  scrape keeps the last-good figures with `stale: true` and exits 2.
- `scripts/wrreb_monthly.ps1` is the Task Scheduler wrapper: it runs r/16b,
  logs to `logs\wrreb-<stamp>.log`, and sends a failure alert (email + ntfy
  topic `hed-wrreb-monthly-jks`, via `mb-parcelsearch\alert-lib.ps1`) when the
  scrape fails, comes back stale, or has not advanced to last month's release.
  `-TestAlert` sends one test alert.
- `scripts/schedule_wrreb_monthly.ps1` registers the task
  `housing-economic-wrreb-monthly` (12th of each month 10:15; run it elevated
  for S4U, then `_scheduled-tasks\export-all.ps1`).
- In the browser, `web/src/wrreb-store.js` is a Local Data source (`wrreb`,
  folder `WRREBMarket`) filled by the Local Data strip. `economic-update.js`
  merges the figures into the Residential Real Estate section when the store
  holds them, and otherwise says they are internal and how staff load them.

### CREA MLS® HPI benchmarks (local, internal only)

The MB Economic Update's HPI sentence and Figure 3, and the Affordability tab's
purchase factor, use CREA's MLS® Home Price Index single-family benchmarks
(Winnipeg, Calgary, Edmonton, Saskatoon, Regina, Vancouver, Victoria). CREA's
terms (crea.ca/legal) allow private, non-commercial use and need CREA's prior
written consent to publish HPI values or charts, so since 2026-11-27 **the site
does not ship them** and the GitHub workflows do not scrape them.

- `r/16_scrape_mls.R` runs on Jason's PC only (same CI guard as r/16b) and
  writes `mls_benchmark.json` to
  `<Dropbox>\SharedInfo\AppMarketData\AppMarketData-Internal\CREAHPI\`
  (`--out` overrides). A failed scrape keeps the last-good file with
  `stale: true` and exits 2.
- `scripts/wrreb_monthly.ps1` (task `housing-economic-wrreb-monthly`) runs r/16
  after r/16b and alerts the same way when it fails or comes back stale.
- In the browser, `web/src/crea-store.js` is a Local Data source (`crea`,
  folder `CREAHPI`). Without it the Economic Update says the HPI is internal,
  and the Affordability tab shows purchase factors as `**` with a note.
- The **MLS® HPI** tab (`web/src/mls-hpi.js`, arithmetic in `mls-hpi-data.js`)
  charts the same file's `winnipeg` block: benchmark price and index for all six
  property types, monthly from 2005. Click the chart to label a month; the table
  gives the change from each labelled month to one end month. Winnipeg board
  only: CREA's workbook has no subareas (2A, 4D). A file from before r/16 wrote
  `winnipeg` shows the single-family benchmark alone, with a note. CREA restates
  history every release, so the source line says how far the data runs.

### Market returns, XIC & ZFL (local, internal only)

The Market Discount Rates tab's growth-of-$100 chart and narrative compare
inflation with the S&P/TSX total return (iShares XIC.TO) and long Government of
Canada bonds (BMO ZFL.TO), using Yahoo Finance adjusted closes. Yahoo grants no
licence to republish its prices, so since 2026-11-27 **the site ships only the
CPI line and the GIC rates** (`r/28_scrape_investment_context.R`, weekly in CI).

- `r/28b_scrape_market_returns.R` runs on Jason's PC only (same CI guard) and
  writes `market_returns.json` to
  `<Dropbox>\SharedInfo\AppMarketData\AppMarketData-Internal\MarketReturns\`
  (`--out` overrides). A failed fetch keeps the last-good series with
  `stale: true` and exits 2. `npm --prefix web run data:returns` runs it on demand.
- `scripts/wrreb_monthly.ps1` runs it monthly after r/16 and alerts on failure.
- In the browser, `web/src/market-returns-store.js` is a Local Data source
  (`returns`, folder `MarketReturns`). Without it the tab compares inflation
  only and says why.

### Census Profile tab (run-once, separate from `data:all`)

The **Census Profile** tab (Population & Dwelling Trends 2006–2021 + a
Demographics comparison across three user-chosen areas at a selectable census
period, the web port of the MBCensusData report) is built by
`r/12_census_profile.R` into `web/public/data/housing/census_profile.json`. The
tab has three free area pickers (any Manitoba geography or Winnipeg Community
Area / Cluster / Neighbourhood) feeding both tables, and a Census-period
selector. The period drives only the Demographics table + demographic charts;
the Trends table/chart always span all censuses. `demo` is keyed by census year
(2021 plus best-effort 2016 & 2011 — period-of-construction buckets and the
income reference year shift each census, and 2011 long-form is the NHS, so those
earlier years are fetched leniently and some rows blank out). It
uses StatCan census via **CensusMapper / `cancensus`** (a different source than
the rest of the pipeline), so it is **deliberately excluded from `data:all`**
and from the GitHub Actions refresh — census data is 5-yearly, and CI has no
CensusMapper key. Re-run it manually only when a new census is released:

```pwsh
# CensusMapper key (see MBCensusData/"Cancensus API Key.R") — pass via env:
$env:CM_API_KEY="CensusMapper_xxx"; npm --prefix web run data:census
```

The tab also auto-writes a **community-profile narrative** (growth, income,
dwelling values, housing stock, employment by industry — Area 1 read against
Areas 2/3 as benchmarks, with a Word download; `web/src/census-narrative.js`,
see `docs/neighbourhood-narrative-plan.md`). Its "Employment by industry"
paragraph and table come from `r/26_census_industry.R` → 
`web/public/data/housing/census_industry.json`: labour force aged 15+ by the 20
NAICS sectors plus commuting destination (works in own municipality / elsewhere
in the census division / elsewhere in the province), 2021 + 2016, for PR/CMA/CD (MB/SK/AB/BC) and every Manitoba
CSD. Same CensusMapper key and run-once rules as `r/12`; it is in
`census-refresh.bat`. `CENSUS_INDUSTRY_WPG=1` also aggregates the Winnipeg
Community Areas / Clusters / Neighbourhoods from the 1,130 City DAs (2021 only —
most of a free-tier daily quota on a cold cache, resumable through the shared
cache). The committed file includes them and `census-refresh.bat` sets the flag;
running r/26 without it drops them. The narrative simply omits the paragraph
for any area/period the file lacks.

For **Winnipeg** subjects (neighbourhood / cluster / community area) the
narrative switches to Winnipeg mode: a "Location" paragraph (downtown distance
and direction, boundary street per side, arterials through and nearby, rivers)
from `r/29_build_wpg_nbhd_context.R` → `web/public/data/geo/wpg_nbhd_context.json`,
and an "Employment" paragraph that reads residents' sectors against the city
(no commuting or service-centre read). r/29 samples each City of Winnipeg
neighbourhood / cluster / community-area boundary every 25 m and names each
side after the nearest street (City Road Network), rail line or river
(OpenStreetMap, © OpenStreetMap contributors, ODbL); arterials come from the
curated `r/lib/wpg_arterials.csv` (the City's road data has no road class — edit
the list freely). Needs sf; run-once; downloads cached under `r/lib/cache/geo/`.
A "Land use" paragraph comes from `r/30_build_wpg_nbhd_landuse.R` →
`web/public/data/geo/wpg_nbhd_landuse.json`: share of zoned land by category
(City Zoning By-law Parcels, current state — worded "Based on current zoning")
and commercial corridors (a curated arterial with commercial zoning on the
area's side along ≥ 35% of at least 400 m of frontage). Run-once, ~1 minute.
Development plan, housing vintage, schools and hospitals come from
`r/31_build_wpg_nbhd_character.R` → `web/public/data/geo/wpg_nbhd_character.json`:
the OurWinnipeg / Complete Communities urban-structure layers (Mature / Recent /
New Community, Downtown, Employment Lands, Rural and Agricultural, Airport,
plus named Major Redevelopment Sites and Regional Mixed Use Centres) read as a
life-cycle stage; the middle half (25th–75th percentile, dwelling-weighted) of
year built from the assessment roll (houses, duplexes, row housing and condos —
the roll has no year built for rental apartment blocks; areas with fewer than 20
residential lots are skipped); OpenStreetMap schools and hospitals, plus the
nearest acute-care hospital (curated list in the script). Run-once, ~1 minute.
A "Recent development" paragraph comes from `r/32_build_wpg_nbhd_permits.R` →
`web/public/data/geo/wpg_nbhd_permits.json`: City Detailed Building Permit Data
(it4w-cpf4) for the last five years — dwelling units created by building type,
units lost to demolitions / changes of use, new non-residential buildings —
read against 2021 census households (≥ 15% very active, ≥ 5% steady, ≥ 1.5%
modest). Delete `r/lib/cache/geo/wpg_permits_recent.csv` and re-run to refresh.

Its "Access and roadways" paragraph (municipalities only) comes from
`r/27_build_csd_highways.R` → `web/public/data/geo/mb_csd_highways.json`:
the **Manitoba Road Network 2023** (Manitoba Transportation and Infrastructure
via the Manitoba GeoPortal, Manitoba Open Data Licence; cached under
`r/lib/cache/geo/`) filtered to PTH + PR routes, dissolved by signed number and
intersected with the shipped `mb_csd.geojson` — routes through each CSD,
routes within 15 km (distance + compass direction), and the distance and
direction from Winnipeg. That distance is straight-line from the municipality's
**main town** to the city limits ("measured from Elm Creek" in the prose when
the town's name differs): the most populous OpenStreetMap place inside it, or
in a town / village / city it surrounds, ranked by 2021 Census population
(`r/lib/statcan_places.R`: designated places 98-10-0012 and population centres
98-10-0011, from www150); `CENTRE_OVERRIDE` holds hand corrections. No key;
run-once (`npm --prefix web run data:highways`); re-run only if the road
network or CSD boundaries change.

Its "Services and amenities" paragraph is the one manual input: a **Services
checklist** under the narrative (municipalities only) where the appraiser ticks
which of five things the community has; the rubric in `web/src/service-tier.js`
makes the call (full-service = grocery store, bank or credit union, medical
clinic and a school to Grade 12; regional centre = those plus a hospital and a
population of 5,000+; limited = some of the four; minimal = none) and writes
the sentence, naming the nearest
larger centre for whatever is missing. Ticks are saved per municipality in the
browser (localStorage) only — nothing is published. Rural POI data is too patchy
to automate this; the definitions are the asset.

Separately from the run-once census build, `r/23_scrape_population_estimates.R`
(part of `data:all` and the monthly refresh) pulls StatsCan's **annual July-1
population estimates** (table 17-10-0155, 2001–present, 2021 boundaries) for
every western municipality and province into
`web/public/data/housing/population_estimates.json` — the Census Profile tab
renders these as a "Population — annual estimates" chart, giving a
between-censuses trend for any selected province or municipality.

A companion script, `r/12b_wpg_city_history.R`, then **appends earlier-census
history (2006/2011/2016) to the Winnipeg neighbourhoods, clusters and community
areas** from the **City of Winnipeg Open Data portal** (data.winnipeg.ca,
Community Social Data Strategy tabulation of Statistics Canada Census data,
Open Government Licence – Winnipeg). CensusMapper DA-aggregation only yields
2021 for those virtual geos. It needs **no API key**; portal responses are
cached under `r/lib/cache/wpg_open_data/` (gitignored) so re-runs are offline.
2011 and 2016 come from the long "Census Values" dataset (`ckim-fid6`), which
publishes neighbourhoods, clusters and community areas directly, so cluster/CA
medians are real values; 2006 comes from the wide `bfic-t43j` (population) and
`cem6-ktqa` (dwelling) datasets and is trends-only. It also carries **dwelling
condition** so the **Housing Stock** tab can offer the Winnipeg clusters/CAs
alongside the standard geographies; 2021 condition is not on the portal, so the
cluster/CA 2021 condition still comes from the City's legacy 2021 per-cluster/CA
`.xlsx` (cached under `r/lib/cache/wpg_city/`). Neighbourhoods match by name
(~176–181 of 211; the rest are industrial/zero-population areas with no City
profile, plus a few that changed names/boundaries between censuses). Every run
prints an old-vs-new comparison of the values already in `census_profile.json`
(exact matches, differences, newly filled, lost) and writes the full table to
`data/12b_compare.csv`. Run it after `r/12` (`census-refresh.bat` does both):

```pwsh
Rscript r/12b_wpg_city_history.R            # no key; appends WPG 2006–2016
Rscript r/12b_wpg_city_history.R --dry-run  # comparison only, JSON untouched
```

Until Nov 2026 this script read the City's legacy.winnipeg.ca census
spreadsheets, which fall under City website copyright; the portal carries the
same tabulation under an open licence.

Coverage: all Manitoba PR / CMA-CA / CD / CSD geographies, plus the City of
Winnipeg virtual geographies (Community Area / Cluster / Neighbourhood,
dissemination-area aggregated via `r/lib/wpg_geography_lookup.csv`; clusters and
community areas additionally carry 2006–2021 trends + 2011/2016 demographics
from the City of Winnipeg, and most neighbourhoods carry 2006–2021 trends +
2011/2016 demographics from the City's per-neighbourhood profiles). Free
CensusMapper keys are capped at **500 region identifiers/day (5,000/month)**, and
Winnipeg has ~1,130 dissemination areas — more than one day's allowance — so the
DA pull is chunked (18 DAs/request) and the cache is persistent, making the run
**resumable**: re-running on later days replays cached chunks for free and pulls
~500 more, so the full Winnipeg build completes over ~3 days (or in one run with
a higher quota from CensusMapper's maintainer). If the daily/monthly quota is
exhausted mid-run the script still writes all standard Manitoba levels and skips
the Winnipeg virtual geos with a warning; re-run later to add them. Standard
Manitoba levels are cached after the first build, so those re-runs are free.

#### Find by address (Winnipeg)

The Census Profile sidebar has a **Find by address** box that resolves a
Winnipeg street address to its Neighbourhood / Neighbourhood Cluster /
Community Area, loads the **cluster** as Area 1, and offers the other two
levels as one-click alternates. It is entirely offline — no geocoder, no API
key, no external request — so the strict CSP is untouched.

`r/25_build_wpg_address_index.R` builds the index from two City of Winnipeg
open datasets (Open Government Licence – Winnipeg): the **Addresses** file
(~244k active civic addresses with coordinates and the City's own neighbourhood
label) and the **Census Boundaries** file (the 23 cluster + 12 community-area
polygons). Each address point is placed in its cluster and community area by
point-in-polygon; the neighbourhood is the City's per-address label. Verified
over all 244,175 addresses: every neighbourhood falls wholly inside one cluster,
and only 10 addresses miss every polygon.

A census dissemination-area join was tried first and measured *worse* — DAs are
coarser than neighbourhoods in newly-built areas and the lookup assigns each DA
wholly to one neighbourhood, so it disagreed with the City's own labels for
11.7% of addresses at neighbourhood level and 4.1% at cluster level. The script
header records the detail.

The output is collapsed to per-street, per-parity number runs — 4,556 streets,
6,889 runs, **121 KB (~43 KB gzipped)** — and the build replays every address
through the written file, aborting if a single one resolves wrongly. Note that
26 of the City's 237 neighbourhoods are newer or finer than the 2021 DA vintage
`r/12` builds from (Prairie Pointe, Crestview, Leila North, Bridgwater Lakes,
Exchange District, …); those addresses still resolve, and the neighbourhood row
shows "no profile" while the cluster and community area load normally.

**It runs on the monthly refresh.** The City's boundaries never move; only the
address list does. So the neighbourhood → cluster → community-area hierarchy is
derived once from the polygons and committed as `r/lib/wpg_nbhd_hierarchy.csv`
(237 rows), and the routine rebuild is pure text — fresh addresses joined to
that CSV by name, needing only `jsonlite`. That matters because `sf` (and its
GDAL/GEOS system libraries) is **not** installed on the refresh runner; the
fast path never touches it, so the index stays current with new subdivisions
automatically.

```pwsh
npm --prefix web run data:wpgaddr                    # fast path (what CI runs)

# Re-derive the hierarchy from the City's polygons — needs sf. Normally you
# never run this by hand: rebuild-wpg-hierarchy.yml does it quarterly.
$env:WPG_ADDR_REBUILD_HIERARCHY="1"; npm --prefix web run data:wpgaddr
```

**The hierarchy rebuilds itself quarterly.** `rebuild-wpg-hierarchy.yml` runs on
the 5th of Jan/Apr/Jul/Oct: it apt-installs GDAL/GEOS/PROJ (the only job in the
repo that needs them), re-derives the hierarchy by point-in-polygon over all
~244k address points, rebuilds the index, and commits whatever moved. It
distinguishes the two: a changed **hierarchy** means the City moved its
geography, so it opens an issue naming the added and removed neighbourhoods;
a changed **index** alone just means new addresses in existing neighbourhoods,
which the monthly refresh does all year, so it commits with a
`data: refresh Winnipeg address index` subject and no issue. Either way the
commit message says which it was. A failure there breaks
nothing: the committed hierarchy and index stay put and the monthly refresh
keeps using them, so the only cost is that a brand-new neighbourhood stays
unrecognised until the next successful run. That is also why the monthly
"new neighbourhood name" alert is a heads-up rather than a task — it resolves
itself at the next quarterly rebuild.

Both paths produce a byte-identical index. Three guards keep an automated run
from publishing junk: a **new neighbourhood name** the hierarchy doesn't cover
is excluded and written to `data/wpg_address_new_nbhds.txt`, which the workflow
turns into a GitHub issue; the index **may not shrink** more than 2% in street
count against the committed one (override with `WPG_ADDR_ALLOW_SHRINK=1`); and
every address is replayed through the written file before the build ends. The
step is best-effort in the workflow, like `r/24` — a City open-data outage
leaves the committed index in place rather than failing the whole refresh.

### Refresh schedule

| Workflow | Cron (UTC) | What it pulls |
|---|---|---|
| `refresh-data.yml` | 2nd of every month + 28th of Jan + 28th of Jul | Full pipeline: CMHC Rms/Srms/Scss + BoC + StatsCan + Winnipeg address index |
| `refresh-indicators.yml` | Every Monday | BoC + StatsCan only (skips the slow CMHC scrape) |
| `rebuild-wpg-hierarchy.yml` | 5th of Jan / Apr / Jul / Oct | Re-derives the Winnipeg neighbourhood → cluster → community-area hierarchy from the City's polygons (the only job needing `sf`) |

CMHC publishes the Rental Market Survey twice a year (April + October).
The Jan/Jul crons are timed to catch the typical release window so rental
data refreshes within hours of CMHC publishing.

### Email notifications (optional)

Both workflows send an email on failure. The CMHC refresh emails on success
only when data actually changed; the indicators refresh emails every run,
with a "no new data" subject when nothing was committed, so a missing Monday
email means the run did not happen. To enable, add these to the GitHub repo:

- **Secret** `MAIL_USERNAME` — sender SMTP username (e.g. Gmail address)
- **Secret** `MAIL_PASSWORD` — sender SMTP app password
- **Variable** `MAIL_TO` — recipient address
- Optional **variables** `SMTP_HOST` / `SMTP_PORT` — defaults to
  `smtp.gmail.com:587`

If any of those is missing the notification step is silently skipped — the
workflow itself still runs and (on failure) opens a GitHub issue.

The indicators success email carries a summary built by
`scripts/refresh_summary.py` (also written to the run's Summary tab): which
indicator groups advanced and by how many records, the CREA HPI as-of
month with its stale flag, and any pipeline lines that signal a
scrape fell back to last-good data. The `Commit` link is the data commit the
run pushed. The same summary goes out under a "no new data" subject when
nothing changed, since a scrape that keeps falling back to last-good data
also looks like "no change". That includes `r/14`'s history-shrink guard: a
series that comes back with more than 20% fewer records than the last build
(a partial StatsCan reply) keeps its last-good history, with this run's
values laid over it, and gets a "history shrank" note. Set
`INDICATORS_ALLOW_SHRINK=1` for a run that shortens a series on purpose
without changing its vector. Both schedules run at 04:41 UTC; the earlier
07:23 UTC slot was queued 2–8 hours late by GitHub every time.

## Verifying the pipeline

After `data:all`, run `Rscript r/99_verify_samples.R` — it makes 5 fresh `get_cmhc()` calls and compares them to the generated JSON shards. Non-zero exit on mismatch.

## Data sources & attribution

All data is from public Canadian sources. Attribution is required by the
respective publishers' open-data terms and is surfaced in every Excel
export's Metadata sheet, in the per-tab and sitewide footers in the app,
plus the in-app indicator chart captions.

- **CMHC Rental Market Survey (RMS)**, **Secondary Rental Market Survey
  (SRMS)**, and **Starts & Completions Survey (SCSS)** via von Bergmann, J.
  (2025) [`cmhc`](https://github.com/mountainMath/cmhc): R package to
  access, retrieve, and work with CMHC data. Use or reproduction of any
  CMHC data shown here is subject to the [CMHC Licence Agreement for the
  Use of Data](https://www.cmhc-schl.gc.ca/professionals/housing-markets-data-and-research/housing-data/cmhc-licence-agreement-use-of-data),
  including its attribution requirements. This product is not affiliated
  with or endorsed by CMHC.
- **Statistics Canada Web Data Service** via the [`cansim`](https://github.com/mountainMath/cansim) R package.
  Contains information licensed under the [Statistics Canada Open Licence](https://www.statcan.gc.ca/en/reference/licence).
- **Bank of Canada Valet API** — [terms](https://www.bankofcanada.ca/terms/). Free reuse with attribution.

## Licence

Code is MIT-licensed — see [LICENSE](LICENSE). Bundled data is subject to
the source publishers' terms listed above.
