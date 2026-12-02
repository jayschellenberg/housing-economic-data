# Design fixes brief (2026-12-02)

Design fixes for the Housing & Economic Data site
(https://housing-economic-data.vercel.app/), done as THREE separate PRs in the order below.
Status of each item is kept at the bottom of this file.

## Rules for all three

- Small, targeted changes. No redesign, no change to data or chart values, keep the maroon/navy look.
- Start each PR from a fresh branch off an up-to-date main. Do not start while
  another branch has uncommitted edits to web/index.html; run `git status -sb` first.
- Before committing: show the diff, run `npm test` and lint, and check each fix in the running app.
- Any change that touches a chart also needs a headless PNG export check
  (1950x1050 @ 300 DPI, export y ticks = screen ticks).
- If a claim below does not match what the app shows, stop and report it
  instead of fixing something that is not broken.
- Finish each PR with a list: each item done / not done, and the files changed.

## PR 1: Copy, loading states, empty states (low risk)

1. Copy
   - web/index.html "All four charts as images - one per page / worksheet."
     Drop the number ("All charts as images ...").
   - "Rental Market Survey (Rms)" (index.html, 3 places) and "Starts & Completions
     Survey (Scss)" (1 place): first check the acronym casing CMHC uses in its own
     attribution wording. Change to RMS / SCSS only if that matches. These are licence footnotes.
   - "(Expt)": keep the short tab labels as they are. Spell out "Experimental" in the
     Local Data link's title text and in each tab's page heading or intro line instead.
   - Local Data > Cap Rates empty state: add one short next-step line and shrink the blank area.
2. Loading states
   - Economic Snapshot, Commercial Leasing and Housing Starts render empty for 1-2 s.
     Add a plain "Loading..." line in the main area with a reserved min-height so
     nothing jumps when data arrives. No skeletons. Tabs lazy-init, so add it in each tab's init.
3. Affordability Purchase card
   - Replace "no home-price data" (web/src/affordability.js) with
     "Not available for <area>" plus a one-line reason.
   - Do not hide the card and do not auto-switch Tenure.
   - Keep "**" as the missing-data marker in tables.
4. Cheap extras
   - Stop x-axis labels colliding on the Agriculture year-over-year and Average Rent
     Change charts (tick count or rotation in the shared chart code).
   - Equalize chart card heights within a row. Do not force titles to one line.
   - Make the "Download PNG" buttons larger.

## PR 2: Header, tab bar, accessibility

5. Narrow and zoomed layouts
   - First check whether the header is actually pinned. If it is, unpin it or make only the tab row sticky.
   - Hide the long tagline paragraph below a breakpoint.
   - Let the "Company (signs your charts)" field wrap under the group links at narrow
     widths; it does not need to share a row with the title there.
   - Check at 200% zoom and at a 390px-wide viewport. 300-400% is not a target.
6. Tab bar height
   - The menu trigger showing the open tab ("Rental · Rental Charts") is deliberate; keep it.
   - Stop it changing the row height: when a menu's tab is active, show only the
     current tab name without the group prefix, or truncate the current-tab text at
     a fixed max width with an ellipsis. Pick whichever is the smaller change.
   - The tab row must be the same height whichever tab is active, at 1280px and wider.
7. Accessible names and focus order
   - Inspect the accessibility tree first. Report the actual accessible name of the
     Rental and Housing menu triggers on each tab, and the actual tab order through the header.
   - Fix only what is wrong. If a trigger's name is just "·", fix the cause (CSS
     content or nav-menus.js) so the name reads "Housing" or "Housing, Affordability".
     Do not add an aria-label that hides the current tab.
   - The Local Data link already precedes the Company input in the DOM; reorder only
     if the measured focus order is wrong.
   - Keep the visible focus rings.

## PR 3: Chart visuals and contrast (needs Jason's sign-off on the look)

8. Chart series
   - In the Rental charts four of five lines are dashed with similar dashes and differ mainly by hue.
   - Keep a solid line for Total only. Give the other series clearly different dash
     patterns and a colour-blind-safe palette that stays within the maroon/navy look.
   - No per-point markers and no end-of-line labels. Make sure a clear legend is present.
   - Apply the same rules to the other multi-series charts through the shared card builders.
   - Show before/after PNG exports of one Rental chart and one indicator chart before going further.
9. Contrast and small text
   - Measure: "Source:" lines, the CMHC "Adapted from..." footnote, change chips,
     chart axis ticks, input placeholders, "as of ..." text in indicator cards,
     inactive tab text on the grey bar, and the "Company (signs your charts)" label on the navy header.
   - Fix only the ones under 4.5:1 or under 12px, and report before/after ratios for those.
   - Axis ticks are shared with the PNG export; check the export after changing them.
10. Dead space
   - Affordability chart fills only ~40% of the main width: make it fill its card.
   - Housing Stock cards: remove the blank gap between chart and source line.
   - Legend text 12px minimum.
   - Card sizing rules from PR #76 still apply (attach the card before building,
     export box vs grid stretch). Check a PNG export from each changed card.

## Status

| Item | PR | Status | Files |
|---|---|---|---|
| 1 Copy | 1 | done (Cap Rates blank area not shrunk: it is the panel min-height every tab shares) | web/index.html, README.md |
| 2 Loading states | 1 | done (also Construction Cost) | web/src/busy.js (new), web/src/main.js, web/src/starts.js, web/src/lib/tailwind.css |
| 3 Affordability Purchase card | 1 | done | web/src/affordability.js, web/src/lib/tailwind.css |
| 4a X-axis label collisions | 1 | done | web/src/chart.js, web/src/plot-theme.js, web/src/indicator-chart.js, tests |
| 4b Equal card heights | 1 | no change needed: cards in a row already stretch to equal height; plots start lower under a wrapped title (left as is) | |
| 4c Larger Download PNG buttons | 1 | done (whole chart-actions row, 11px → 13px, 32px min height) | web/src/lib/tailwind.css, web/src/lib/subapp-house.css |
| Dev proxy for /gh-data | 1 | merged in PR #319; added so CMHC shards load under npm run dev | web/vite.config.js |
| 5 Narrow / zoomed header | 2 | done. Header was never pinned (static), so nothing to unpin. Taglines hide below 768px; Company field already wraps under the links. Checked at 640px (≈200% zoom) and 375px. Tab bar still wraps to 3 rows at 640 and 5 at 375 (left: fixing it is a redesign). | web/index.html |
| 6 Tab row height | 2 | done. Measured: at 1250-1280 opening a menu tab ("Rental · Rental Charts", the landing tab) pushed Agriculture to row 2. Now an open menu shows only the tab's name ("Secondary Rental ▾", long names ellipsed at 11em) and an invisible end-of-row spacer keeps total width constant. Same height on every tab at every width tested: Housing bar 1 row from 1280px, Local Data from 1600px. | web/src/nav-menus.js, web/src/lib/tailwind.css, web/test/nav-menus.test.js |
| 7 Names / focus order | 2 | done. No "·" name found, and the separator is gone anyway; open-menu triggers carry aria-label "Rental, Rental Charts". Focus order already matched the layout (links, Company field, tabs; no positive tabindex): no reorder. Focus rings untouched. | web/src/nav-menus.js |
| 8 Chart series | 3 | done (look signed off by Jason 2026-12-02 from before/after PNGs). Total/All stays solid; every other series gets its own dash (dash, dot, dash-dot, long dash, …); legends draw a line swatch in the series' colour and dash (bar legends keep squares). Palette: the mid green that read as olive beside the red became teal; the red is deeper. All palette colours ≥ 3:1 on white. No markers or end labels added. Applies through buildChartCard and buildIndicatorCard. | web/src/plot-theme.js, web/src/chart.js, web/src/indicator-chart.js, web/src/lib/tailwind.css |
| 9 Contrast, small text | 3 | done. Already passing (unchanged): Source lines 10.8:1 at 12.5px, CMHC footnote 4.6:1 at 12px, axis ticks 7.7:1 at 13px, "as of" 4.8:1, inactive tabs 7.0:1 at 13px, Company label 14.5:1 at 12px. Fixed: input placeholders 3.4:1 (Company field 2.6:1) → 4.8:1; change chips 10.5px → 12px, their 90d/12mo/24mo label 4.0:1 on the red chip → 6.3:1; latest-value / "as of" row 11.5px → 12px; source detail 11.5px → 12px. Axis ticks untouched, so the export is unchanged. | web/src/lib/tailwind.css, web/src/lib/subapp-house.css, web/index.html |
| 10 Dead space | 3 | done. Affordability: one card sat in a two-column grid (half width); now full width and drawn at the card's width. Housing Stock: 640px charts scaled into half-width cards left a 139px blank band above the source line; now drawn at card width with no 330px floor (gap 6px). Plot's own colour legend 10px → 12px; legend note 10.5px → 12px. Both cards redraw for the PNG export (checked at 1950x1050). | web/src/affordability.js, web/src/housing.js, web/index.html, web/src/lib/tailwind.css |

## PR 4: Follow-up from an outside re-check (2026-12-02)

A second reviewer (Grok) re-checked the live site after PR 3. Five points held up; the rest were deliberate (header redesign at high zoom, sub-view name on the open menu, Cap Rates panel height, marker shapes, one-line titles) or already measured as passing.

| Item | Status | Files |
|---|---|---|
| Loading boxes on Housing Starts (first load), Housing Stock, Agriculture | done. Starts' box covered only its second download, not the place list fetched first; the whole tab init is now wrapped. withBusy now nests (the box stays until the last load on that area settles). Checked with downloads slowed 2.5 s. | web/src/busy.js, web/src/main.js, web/test/busy.test.js (new) |
| Empty row under the tab bar | done. At 1210-1270px the invisible end-of-row spacer wrapped alone onto a new row. There the bar now goes compact: open menus keep their group name ("Rental ▾"; aria-label and tooltip still name the tab) and no spacer is needed. The same fallback covers a few narrow widths where a long name pushed a tab onto an extra row (690px, Secondary Rental). Measured headless on every tab: Housing bar same height on every tab from 360 to 1400px, one row from 1210px (was 1280); Local Data bar from 700 to 1800px, one row from 1500px (was 1600). | web/src/nav-menus.js, web/src/lib/tailwind.css |
| Snapshot cards: "as of" and Source text | done. .cmhc-kpi-meta 11px → 12px, .cmhc-kpi-source 10px → 12px (contrast was already 4.6:1). | web/src/lib/tailwind.css, web/src/lib/subapp-house.css |
| Affordability gap above the Source line | done. The same 330px plot floor as Housing Stock; removed for this card. Axis title to Source line 62px → 12px. PNG export unchanged. | web/src/affordability.js, web/src/lib/tailwind.css |
| "(Expt)" tab names | not done: left as is (Jason's call). | |
