# Pulse service operations

Install dependencies and run the app with `npm ci && npm start` (Node.js 20 or newer). `npm start` builds the React client when `client/dist` is absent, then serves the page and read-only API at **http://127.0.0.1:8000**; `make run` is an equivalent local shortcut. Run the pure-function and API suite with `npm test` or `make test`.

Pulse is a single-page operations dashboard for 30 days of usage across eight services. It highlights derived service status, matched-week error and spend changes, daily trends, a sortable service table, and the data-quality decisions behind the totals.

## Data handling

At startup, `server/index.js` reads `data/service-usage.json` once, runs the pure cleaner, and retains the result in memory. During the port, the former Python dashboard was consulted only for the clean row count and 30-day totals; its source has been removed from the deliverable.

| Finding | Count | Treatment |
| --- | ---: | --- |
| Exact duplicate | 1 | Count the identical observation once. |
| Label collision | 1 | Quarantine `Payments-API` on Oct 19; retain the uniquely lowercase canonical `payments-api` row. No case-folded value is silently merged. |
| Missing service-day | 1 | `web-gateway`, Oct 19; keep the gap explicit and exclude its unmatched pair from comparison. |
| Missing p95 | 2 | `media-resize` on Oct 5 and `auth-api` on Oct 15; preserve request/error/valid-cost contributions and omit only latency. |
| Negative cost | 1 | `search` on Oct 9, -$130.28; preserve requests/errors and exclude this cost from spend and cost-per-1,000 calculations. |

The cleaned dataset contains **239 rows**, **44,229,319 requests**, a **0.379%** aggregate error rate, **$16,713.25** valid spend, and **295.9 ms** mean of daily service p95 observations (not an aggregate latency measure). These match the supplied fixtures. Values are never interpolated or silently altered. Issue notes are available on the page and from `/api/v1/data-quality`.

## Comparison and status rules

The default view compares Oct 24–30, 2026 with Oct 17–23. Each service-day is paired with the same service seven days earlier; only rows valid for the metric are included. This controls for weekday seasonality and prevents the missing gateway day from looking like growth. The default comparison has **55 matched service-days** and excludes the incomplete `web-gateway` Oct 19/26 pair. Traffic is +0.0%, spend +1.5%, and aggregate error rate rises from 0.35% to 0.63% (+0.28 pp, 1.8x). Search moves from 331 to 1,059 ms p95 and 0.84% to 2.70% error rate; the other services' error rate falls from 0.25% to 0.23%.

Per-service status requires at least 5 matched days and 10,000 requests in each window. Critical: p95 is at least 2x and +150 ms, or error rate is at least 2x and +0.5 pp. Watch: p95 is at least 1.3x and +50 ms, or error rate is at least 1.5x and +0.2 pp. Otherwise it is Healthy. On this fixture Search alone is Critical; seven services are Healthy. Reports' steady ~960 ms p95 is treated as its baseline rather than a regression. Search has a five-day rising p95 streak through Oct 30; the baseline signal first crossed on Oct 21.

Latency percentiles are not averaged across services because a combined p95 is not meaningful from per-service percentiles. The UI therefore shows p95 per service and uses request-weighted `sum(errors) / sum(requests)` for error rates. “Today” means the latest date present in the file, **Oct 30, 2026**, not the system clock. Custom date ranges compare equal-length preceding windows; one-day ranges show observed values but no comparison.

## API

All routes are read-only GETs, served by the same process and data snapshot:

| Route | Purpose |
| --- | --- |
| `/api/v1/services` | Data-derived service list |
| `/api/v1/summary?service=&from=&to=&q=` | Observed totals, matched comparisons, derived statuses, thresholds and insight |
| `/api/v1/series?service=&from=&to=&metric=` | Daily values, with missing days represented as null gaps |
| `/api/v1/data-quality` | Issue types, affected rows, counts and treatments |
| `/healthz` | Process health |

Dates use UTC `YYYY-MM-DD`; unknown services, invalid dates, reversed ranges, unsupported metrics, and all-service p95 requests return a structured 400 error. Out-of-range dates clamp to the data and are called out in response metadata. Response metadata carries `as_of`, windows, service, query, clamping and excluded comparisons. Security headers include a restrictive same-origin content security policy; the app makes no runtime network requests.

## Checks

`npm test` uses Node's built-in test runner and covers deterministic cleaning, all data fixtures, totals, matched pairs, rates, missing values, status rules and read-only API behavior. `npm run check` runs those tests plus explicit data expectation assertions. Both run without network access.

`npm run test:a11y` builds the client, starts the app on an ephemeral local port, then uses local Chromium and axe-core at 320, 360, 390, 768, 1024, 1280, 1440 and 1920 px to check WCAG 2.1 A/AA, page overflow, console warnings/errors and external requests. It also exercises the service filter, URL update and reset. The first run requires Playwright's development-time Chromium install (`npx playwright install chromium`); serving the app does not need Chromium or external access. No manual keyboard-only or 200% zoom pass has been recorded.

## Implementation notes

The Node/Express + React/Vite app preserves the earlier dashboard's workspace navigation and richer layout. The first cleanup commit removed the external Google Fonts link, health donut, decorative chips, and sparklines; the restored navigation links to working sections. The Python implementation was consulted only for clean rows and totals, then removed. Current matched-pair, status, and collision behavior is tested against `AGENTS.md` fixtures.

Dependencies: Express serves the API and production client; React and React DOM render the UI; Vite and its React plugin build it; Playwright and `@axe-core/playwright` provide the requested viewport, browser-console, and automated accessibility check.

One improvement with more time: confirm the negative Search cost with the data owner, then make the treatment match its accounting meaning rather than assuming it is invalid for spend.

## Unfinished

- Status strip and dark mode were explicitly deferred.
- A manual keyboard-only pass and a 200% browser zoom check remain to be run.
- Lint and formatting commands are not configured.
