This file is the single source of truth for how this project is designed, built, tested and delivered. Read all of it before writing code. If a rule here conflicts with a default habit, the rule wins. If a rule cannot be met in the time available, say so in the README. Do not silently skip it.
1. Plan before code. First reply with a short plan (modules, API, page sections, what you would cut). Wait for approval or push-back.
2. Priority tiers. Build in this order and stop adding when time is short. 
   - P0 (must): data cleaning with tests, API, one page, three decision numbers, service filter, derived status, data-quality note, one-command run, README.
   - P1 (should): automatic "getting worse" insight, date-range filter, search, all UI states, responsive layout, accessibility floor.
   - P2 (nice): status strip, dark mode, URL-synced filters, CSV export.
3. Small steps. Make one change, run it, check it, commit it. Commit messages say what and why.
4. No invented data. Never fabricate, interpolate or "fix" values silently. Every adjustment is reported to the user on screen and in the README.
5. No unneeded dependencies. Prefer the standard library and vendored files. Every dependency must be justified in the README in one line.
6. No network at runtime. No CDN scripts, fonts, icons or images. The app must work offline after install.
7. Check your own work. After each feature, run the tests, open the page at 3 widths (360, 768, 1440), and look for console errors.
8. Be honest in the write-up. Record what you asked the agent for, what you changed or threw away, and one thing you would change.
An operations lead has ten minutes each morning and 30 days of usage data for 8 services. The first screen must answer, in this order:
1. Is anything wrong right now, and which service?
2. How bad is it compared with normal?
3. Is it getting worse, or is it stable?
4. Is spend or traffic changing in a way I should act on?
Every element on the page must help answer one of these. If it doesn't, remove it.

Definition of a good page: a first-time viewer can say "Search is degrading, errors are 3x last week, spend and traffic are flat" within 10 seconds, without clicking.
service-usage.json: array of rows {date, service, region, requests, errors, p95_ms, cost_usd}, dates 2026-10-01 to 2026-10-30, 8 services.
Implement as a pure function: clean(rows) -> {rows, issues}. No I/O inside it. The function must be deterministic and order-independent.
Normalization (trim, case-fold) is allowed only for display and for detecting collisions. It must never silently change which row counts.
- 241 raw rows → 239 clean rows (1 duplicate removed, 1 label collision quarantined).
- Expected 8 × 30 = 240. The only gap is web-gateway on 2026-10-19 (missing_day).
- 2 null p95_ms (2026-10-05 media-resize, 2026-10-15 auth-api). 1 negative cost (2026-10-09 search, -130.28).
- Clean totals over the 30 days: 44,229,319 requests, error rate 0.379%, spend $16,713.25, mean p95 295.9 ms.
- Error rate = sum(errors) / sum(requests). Never average daily rates.
- Spend = sum of valid cost_usd. Also show cost per 1k requests when useful.
- p95 latency does not aggregate across services. Show it per service. If an all-services figure is shown it must be labeled exactly what it is ("mean of daily p95s"). Prefer showing the worst service's p95.
- Percent change of a rate is relative (0.35% → 0.63% is "1.8x"). Always show both values, and use "pp" for percentage-point differences.
- All dates are UTC calendar dates. "Today" is the latest date in the data (2026-10-30), never the system clock. Show "Data as of Oct 30, 2026".
Weekly seasonality is strong (weekends are 40-50% lower), so compare whole weeks, never single days.
- Current window = the last 7 data days. Previous window = the 7 days before.
- Use matched pairs: pair each (service, date) in the current window with (service, date - 7 days). Include a pair in a comparison only if both rows are valid for that metric.
- Never compare plain sums of unequal windows. The missing web-gateway row on 10-19 would otherwise create a fake +5.7% traffic and +5.2% spend growth.
- When a pair is dropped, say so ("1 service-day excluded from comparison: web-gateway Oct 19/26 incomplete").
- For custom date ranges, the comparison period is the preceding range of equal length, matched the same way. Hide comparisons if the range is shorter than 2 days.
Expected matched results for 7-day windows (Oct 24-30 vs Oct 17-23), tolerance ±0.1:
- Requests: +0.0% (≈9.89M vs 9.89M).
- Spend: +1.5% ($3,834 vs $3,777).
- Error rate: 0.35% → 0.63%.
- Search: p95 331 → 1,059 ms (3.2x), error rate 0.84% → 2.70% (3.2x).
- Excluding Search, the error rate fell (0.25% → 0.23%).
Per service, comparing the current vs previous window (matched):
- Critical if (p95 ratio ≥ 2.0 and Δ ≥ 150 ms) or (error-rate ratio ≥ 2.0 and Δ ≥ 0.5 pp).
- Watch if (p95 ratio ≥ 1.3 and Δ ≥ 50 ms) or (error-rate ratio ≥ 1.5 and Δ ≥ 0.2 pp).
- Healthy otherwise.
- Volume guard: a service needs ≥ 5 matched days and ≥ 10,000 requests per window to be classed. Otherwise show "Not enough data".
- Thresholds live in one config object, not scattered in code. Document them in the UI (an info popover).
- Do not use absolute thresholds that flag a steadily slow service forever (reports runs ~960 ms all month. That is a baseline, not an incident).
- Expected on supplied data: exactly 1 critical (search), 0 watch, 7 healthy.
- Overall status is derived from the per-service statuses. Never hard-code "All systems operational".
- Add a streak line: "p95 has risen for N consecutive days" (search: 5 days to Oct 30; the Oct 24-25 dip means the run is not longer).
- Insight text is built from numbers by templates, with evidence, and offers a next step. Example: 
- Do not show a "health score" unless its formula is displayed. Prefer counts: "1 critical, 0 watch, 7 healthy".
- Stateless JSON over HTTP. Versioned prefix /api/. Read-only GET.
- Endpoints: 
  - GET /api/services → list of services (derived from data, never hard-coded in the client).
  - GET /api/summary?service=&from=&to= → totals, matched comparison, per-service status, insights.
  - GET /api/series?service=&from=&to=&metric= → daily points, with gaps as explicit null.
  - GET /api/data-quality → issues array with type, count, affected rows, and how each was handled.
  - GET /healthz → { "ok": true }.
- Every response includes meta: as_of, window (current and previous ranges), service, excluded (what was left out of comparisons and why).
- Validate inputs. Unknown service, bad date, from > to → 400 with { "error": { "code": "...", "message": "..." } }. Dates outside the data → clamp and say so in meta.
- Server does the aggregation. The client never recomputes business logic.
- Load and clean data once at startup, keep in memory, expose clean rows to handlers read-only. Fail fast with a clear message if the file is missing or invalid.
- Gzip or small payloads. Add ETag or Cache-Control: no-cache plus Last-Modified.
- Use consistent number types: counts as integers, rates as fractions (0.0379), money as numbers in USD. Formatting happens in the UI only.
- No secrets, no tokens, no employer code, no .env committed.
1. Top bar: product name, "Data as of Oct 30, 2026", filter controls (service, date range, search), export.
2. Headline (the answer): derived sentence, e.g. "1 of 8 services needs attention: Search." Under it, one evidence line and the streak.
3. Decision numbers (3): (a) Services needing attention, (b) Error rate now vs previous week with biggest contributor, (c) Spend now vs previous week with cost per 1k requests. Each shows the current value, the previous value, the change, and a one-line "so what".
4. Trend: daily requests and error rate as two aligned panels on a shared x-axis with a shared crosshair. Mark when the incident began.
5. Service table: one row per service, sortable: status, p95 (now vs before), error rate (now vs before), spend, requests, 7-day trend.
6. Data quality: what was cleaned or excluded, always visible (collapsed to one line, expandable).
- One memorable element, everything else quiet. Suggested: the headline plus a service × day status strip (P2). Spend boldness in one place.
- Use whitespace, thin rules and alignment to group. Do not wrap every group in a card. A raised panel is for the single thing that needs emphasis.
- Left-align text and numbers' labels. Right-align numeric table columns with tabular numerals.
- No dead navigation. Do not show "Services" and "Trends" nav items unless they work. A single-page app needs no sidebar.
- Breadcrumbs only if they are links that work.
All styling flows from CSS custom properties defined once on :root. No raw hex or pixel values in components.
css
```css
:root {
  /* neutrals (cool paper + ink) */
  --bg:        #F3F4F1;
  --surface:   #FBFBF9;
  --ink:       #14181B;   /* primary text, 15:1 on --bg */
  --ink-2:     #3F474D;   /* secondary text */
  --ink-3:     #5B636A;   /* tertiary text, must stay >= 4.5:1 on --bg */
  --line:      #D9DCD6;
  --line-strong: #B4B9B1;

  /* accent: focus, links, selected, live indicator only */
  --accent:    #2457D6;
  --accent-ink:#1B44AA;

  /* status: meaning only, never decoration */
  --ok:        #0F7B6C;   --ok-bg:    #E2F1EE;
  --watch:     #8F5A0A;   --watch-bg: #F6EBD3;   /* text-safe amber */
  --crit:      #B3261E;   --crit-bg:  #F8E3E1;
  --neutral-delta: #3F474D;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg:#101315; --surface:#171B1E; --ink:#ECEEEA; --ink-2:#BFC5C2; --ink-3:#98A09D;
    --line:#2A3033; --line-strong:#3A4145;
    --accent:#7CA0FF; --accent-ink:#A9C0FF;
    --ok:#5CCBB8; --ok-bg:#12302B; --watch:#E3B04B; --watch-bg:#33280F; --crit:#FF8A80; --crit-bg:#3A1816;
  }
}
```
Rules:
- Verify every text/background pair meets WCAG AA (4.5:1 body, 3:1 large text and UI). Add an automated contrast check or a documented manual check.
- Status colors are for status only. Delta colors express good vs bad for that metric, not up vs down: more requests is neutral, more errors is bad, more spend is neutral unless beyond a stated threshold.
- Never convey meaning by color alone. Pair with an icon shape, label or pattern ("Critical" text, a distinct marker per status).
- No gradients, no pastel icon chips, no tinted washes as decoration.
- No external fonts. Use a system stack, or self-host a single variable font in the repo. --font: ui-sans-serif, system-ui, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; --font-num: var(--font); with font-variant-numeric: tabular-nums lining-nums; on all numbers, tables and axes.
- One family, roles defined by size and weight (400, 500, 600). Do not use more than 3 weights.
- Scale (rem, base 16px): 12 / 13 / 14 / 16 / 20 / 28 / 40 with line-heights 1.4 / 1.4 / 1.5 / 1.5 / 1.3 / 1.2 / 1.1.
- Headline uses clamp(1.5rem, 1rem + 2.2vw, 2.5rem). Minimum text size is 12px and only for axis ticks. Body is 14-16px.
- Line length for prose is ≤ 70 characters (max-width: 65ch).
- Sentence case everywhere. No ALL-CAPS tracked labels, no eyebrow labels above every heading, no middle-dot meta strings, no spaced em-dash labels, no arrow glyph appended to links, no colored single word or colored period in headings or the logo.
css
```css
:root{
  --s-1:4px; --s-2:8px; --s-3:12px; --s-4:16px; --s-5:24px; --s-6:32px; --s-7:48px; --s-8:64px;
  --r-1:4px;   /* inputs, buttons */
  --r-2:8px;   /* panels */
  --r-pill:999px; /* status chips only */
  --shadow-pop: 0 8px 24px rgb(20 24 27 / 0.14); /* floating layers only */
  --focus: 0 0 0 3px color-mix(in srgb, var(--accent) 45%, transparent);
}
```
- 4px grid. Use only scale values.
- Different radii for different roles. Never one radius on everything.
- No resting shadows on content. Elevation only for popovers, menus and dialogs.
- Borders are 1px --line. Use them to encode structure (table rows, section separation).
Inline SVG only, one stroke weight, 16 or 20px, currentColor. Icons must carry meaning (status, sort direction, close). No decorative icons, no sparkle for "insights".
- Respond to actions only (open, expand, sort, filter), 120-200 ms, ease-out.
- At most one page-load moment (e.g. the status strip draws in once).
- No scroll-triggered fades, no hover-lift on every card.
- Respect prefers-reduced-motion: reduce (disable all non-essential motion).
- Never animate layout properties that cause jank. Use opacity and transform.
Mobile-first CSS. Fluid layout with CSS Grid and Flexbox. min-width media queries plus container queries for components. No fixed pixel widths on containers, no horizontal page scroll at any width from 320px.
css
```css
.page{ width:min(100% - 2*var(--gutter), 1360px); margin-inline:auto; }
:root{ --gutter: clamp(16px, 4vw, 40px); }
```
- Use clamp() for type and spacing, minmax() and auto-fit for grids.
- Touch targets ≥ 44x44px on touch devices (24x24px minimum on desktop).
- Support portrait and landscape. Use 100dvh, not 100vh. Honor env(safe-area-inset-*).
- Tables: wrap in overflow-x:auto, keep the first column (service name) sticky, and keep row height ≥ 44px on touch.
- Charts: SVG with viewBox, redrawn on container resize (ResizeObserver). Reduce tick density on narrow widths, never shrink text below 12px, and hide secondary series labels rather than overlapping them.
- Filters collapse into a single "Filters" sheet below 768px, with an active-filter summary always visible.
- Images and embeds: none required. If added, max-width:100%, explicit dimensions.
- Test at 320, 360, 390, 768, 1024, 1280, 1440 and 1920 widths, and at 200% browser zoom.
The design must survive 80 services and 365 days without redesign:
- Services come from the API. No per-service hard-coded colors, icons or layout.
- Service table supports sort, search, status filter, and pagination or virtual scroll beyond ~50 rows.
- Charts downsample beyond ~400 points (daily → weekly buckets) and say so.
- Status strip scrolls inside its own container, rows grouped by status first.
- Aggregation is server-side and O(n). Precompute per-service-day indexes at startup.
- Thresholds, windows, currency and locale live in config.
- UI components are small and single-purpose (Headline, DecisionNumber, TrendPanel, ServiceTable, DataQualityNote, FilterBar), each taking plain data and no business logic.
- Code split by responsibility: ingest/clean, metrics, insights, api, ui. No circular imports. Pure functions where possible.
Filter bar: service select (with "All services"), date range with presets (Last 7 days, Last 14 days, Last 30 days, Custom), search, Reset. Use custom or well-styled native controls with labels, never placeholder-as-label. Filter state is reflected in the URL (?service=search&from=...&to=...) so views are shareable. Applying a filter updates the page without a full reload and announces results to assistive tech (aria-live="polite": "Showing Search, Oct 1-30").

Decision number: label (plain words, not caps), big value, previous value, change with sign and unit, one-line meaning. Same structure for all three so they scan together. Do not add icon chips or sparklines unless the sparkline has a scale and end value.

Status chip: shape + word + color: "Critical", "Watch", "Healthy". Same component in the table, headline and chart legend.

Insight callout: only when a rule fires. Shows what, evidence numbers, since when, next step ("Check the deploy history for Search around Oct 21"). Dismissible only if the dismissal persists in the session and a count remains visible. No sparkle icon, no "AI" language.

Service table: columns: Service, Status, p95 (now / before), Error rate (now / before), Spend, Requests. Sortable with aria-sort. Default sort: status severity then error-rate change. Row click or Enter filters the page to that service.

Charts: see section 8.

Data-quality note: one-line summary always visible ("5 data issues handled"), expandable list of each issue with count, date, service and treatment. This builds trust, so keep it visible.
- One chart, one measure, one unit. Requests and error rate are separate aligned panels (0.4% is invisible on a requests axis).
- Axes: labeled with units, zero baseline for counts, readable tick format (1.2M, 45 ms, 0.6%). Show the scale on every chart, including any sparkline (end value + min/max).
- Gridlines are light and few. Remove chart borders and unnecessary ink.
- Direct-label series at the line end instead of a legend where possible.
- Mark events: incident start (e.g. "Search degradation begins Oct 21") with a labeled vertical rule. Shade weekends subtly so seasonal dips read as normal.
- De-emphasize normal data and emphasize the anomaly. When a service is selected, show its own baseline band (median ± range of the first two weeks).
- Gaps (missing day, null latency) are drawn as gaps, never as zero or an interpolated line, and are labeled.
- Tooltips on hover and keyboard focus, with exact values and date. A shared crosshair links both panels.
- Provide a "View as table" toggle for every chart (screen readers and exact values), plus an aria-label summarizing the takeaway ("Search p95 rose from 331 to 1,059 milliseconds").
- Colors from tokens. Max 3 colors per chart. Use line style, label or marker to differentiate when color blindness may be a problem.
- No 3D, no pie/donut for time or comparison data, no dual y-axes sharing a panel, no truncated bar baselines.
- Write for the on-call engineer. Plain verbs, sentence case, no filler ("Here's how your services are doing today"). Each text element does one job.
- State the comparison period once, in the header, and reuse it. Do not repeat "vs previous 7 days" in every card.
- Name things consistently ("service", never "stack" or "app"). The same action keeps the same name everywhere ("Reset filters").
- Buttons and links say exactly what happens ("Export CSV", "View traces"), not "Submit" or "Click here".
- Errors don't apologize and are specific: what happened, what to do.
- Numbers use Intl.NumberFormat with a single locale from config: 
  - Counts: 44.2M in summaries, full 44,229,319 in tooltips and tables.
  - Latency: 1,059 ms. Rates: 3 decimals below 1% (0.379%), 1-2 decimals above.
  - Money: $16,713, 2 decimals below $1,000.
  - Deltas always signed: +1.5%, -0.02 pp.
  - Dates: Oct 30, 2026 in UI, ISO in the API.
  - Never show more precision than the data supports.
- Time and relative language ("updated just now") only if backed by real data. Otherwise show the data's as_of.
- Semantic HTML: header, nav (only if used), main, section with headings in order, real <table>, real <button> and <a>. One h1.
- lang="en", a descriptive <title>, a skip link to main.
- Every control has a visible label and accessible name. Errors are tied to inputs with aria-describedby.
- Keyboard: everything reachable and operable, logical order, no traps, visible focus ring (--focus, 3px, ≥ 3:1) on every interactive element. Escape closes popovers and returns focus.
- Contrast as in 5.1. Text resizes to 200% without loss. Reflow at 320px without two-dimensional scrolling.
- Do not rely on hover. Tooltips and menus work on focus and tap.
- Status is never color alone. Charts have a table alternative.
- Live updates announced with aria-live. Loading uses aria-busy.
- Support prefers-reduced-motion, prefers-color-scheme, and forced-colors (use system colors for borders and focus there).
- Run an automated check (axe or Lighthouse) and a manual keyboard pass. Fix everything serious.
- First meaningful content within ~1 s on localhost. Initial JS ≤ ~100 KB uncompressed excluding the chart library. Vendor any library into the repo.
- No layout shift (CLS ≈ 0): reserve space for charts and numbers.
- Debounce search (200 ms). Cancel stale requests (AbortController).
- No memory leaks: clean up listeners and observers.
- No console.error or warnings in normal use. No unhandled promise rejections.
- Escape or sanitize all text rendered from data (no innerHTML with data).
- Add basic security headers where the server allows (X-Content-Type-Options, Content-Security-Policy that matches "no external resources").
- Browser support: latest Chrome, Firefox, Safari, Edge. Use features with graceful fallbacks only.
- Run: one command from a fresh clone, documented at the top of the README (for example make run or python app.py). It installs nothing unexpected and serves on 127.0.0.1:8000. It prints the URL and fails with a readable message on errors (port in use, missing data file).
- Test: one command (make test). Tests run in under a few seconds with no network.
- Layout:
```
/data/service-usage.json
/server/clean.js       pure cleaning + validation
/server/metrics.js     windows, matched pairs, rates
/server/insights.js    status rules, streaks, templates, thresholds config
/server/app.js         Express app factory, read-only routes
/server/index.js       loads data and serves API + built client on 127.0.0.1:8000
/client/               Vite + React: components, lib/format.js, styles/tokens.css
/test/*.test.js        node:test, no network
README.md  AGENTS.md  Makefile
```
- Linting/formatting configured, code readable without comments explaining what, with comments explaining why for the non-obvious (like matched-pair comparison).
- Constants and thresholds in one config. No magic numbers.
- .gitignore is correct. No secrets, no build junk, no node_modules, no large generated files.
- A CI-style check (script) that runs tests and the data-expectation assertions.
Unit (cleaning):
1. Exact duplicate removed, conflicting duplicate quarantined.
2. Null p95_ms excluded from latency, included in requests, errors, cost.
3. Negative cost excluded from spend and reported.
4. Payments-API on 2026-10-19 quarantined and not added to payments-api. web-gateway shows a missing_day.
5. Shuffled input gives identical output.
6. Clean row count is 239. Totals match section 2.3.
Unit (metrics): 7. Error rate is sum/sum (two services with very different volumes). 8. Matched-pair comparison drops incomplete pairs and reports it. A service missing one day in a window does not create fake growth. 9. Weekday alignment: windows are 7 days, pairs are date - 7. 10. Zero-requests case returns null, never NaN.

Unit (insights): 11. Search is critical, all other services are healthy. 12. reports (steady ~960 ms) is not flagged. 13. Volume guard returns "not enough data" for a tiny window. 14. Streak calculation (search: 5 days to Oct 30).

API: 15. Each endpoint returns the expected shape. Invalid service or dates return 400 with the error format. 16. service=search summary equals the values in section 2.5.

UI (smoke, optional): 17. Page loads with no console errors at 360 and 1440 widths. Filter changes URL and content. Reset restores.
1. What it is, in two sentences, and the one command to run and to test.
2. Screenshot (desktop and mobile).
3. Data issues found and how each was handled (use the table in 2.2, with counts).
4. Key decisions: matched-pair comparison and why, status rules and thresholds, why p95 isn't averaged across services, what "today" means.
5. What is tested and what is not.
6. Where you stopped, if you ran out of time.
7. How the coding agent was used: what was asked, what was changed or thrown away.
8. One thing you would change with more time (a real one, e.g. confirm the meaning of the negative cost with the data owner, or learn per-service baselines instead of fixed thresholds).
- Four identical rounded KPI cards with icon chips and sparklines.
- Same radius, same soft shadow on every box. Gradient washes. Pastel tinted metric colors.
- Tracked ALL-CAPS eyebrow labels. A · B · C meta strings. Colored period or single colored word in a heading or logo.
- Friendly greeting as the headline ("Good morning"). Marketing tone in an ops tool.
- Sparkle icons, "AI insights" language, unexplained health scores or donut gauges.
- Hard-coded "All systems operational". Dead nav items. Placeholder text left in place.
- Scroll-triggered fade-ups and hover-lift on every element.
- Averaging p95 across services without a label. Comparing unequal windows. Treating null as zero.
- CDN assets, unpinned dependencies, inline secrets.
Data
- [ ] 239 clean rows. Totals match 2.3. All six issue types handled and listed on screen.
- [ ] Comparisons are matched-pair and documented. No fake growth from the web-gateway gap.
- [ ] Only Search is flagged critical on the supplied data.
Product
- [ ] The first screen answers "what is wrong, how bad, is it worse, what changed in cost" in 10 seconds.
- [ ] Three decision numbers, each with a "so what".
- [ ] Service filter works and is reflected in the URL. Date range and search if built.
- [ ] Headline, status and counts are all derived and consistent with each other.
Design
- [ ] Tokens only, no raw values. No banned patterns.
- [ ] Looks right at 320, 360, 768, 1024, 1440, 1920 and at 200% zoom. No horizontal page scroll.
- [ ] Charts have scales, units, annotations, gaps shown as gaps, a table alternative.
- [ ] All states in section 9 exist.
Quality
- [ ] Axe/Lighthouse clean of serious issues. Keyboard-only pass done. Contrast verified.
- [ ] No console errors. No network requests to other hosts.
- [ ] One command runs it from a fresh clone. One command runs the tests and they pass.
- [ ] README complete, including the honest agent-use note and one thing to change.
- [ ] No secrets or employer code. I can explain every part of this code.