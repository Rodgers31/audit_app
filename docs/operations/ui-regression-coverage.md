# AuditGava UI regression coverage

[The route inventory](../../frontend/e2e/route-coverage.json) names the tests and representative URLs for all 49 Next.js pages. The frontend unit-test gate compares it with the App Router tree. The required PR Chromium jobs build the real Next.js app against isolated data and inert identities. The hosted browser checks visit the production URL as an anonymous reader.

| Area | Required PR checks | Hosted checks |
| --- | --- | --- |
| Home, Budget, Debt, Counties, Audits, Follow the Money | Desktop and mobile journeys, fiscal and entity selection, figures and their scope, source links, measured zero and unavailable data | Page delivery, selected sections, and the Audits headline count against the public API |
| Learning Hub and guides | Search, Constitution reading, glossary and quiz, every Budget Guide step with its qualified value and source, Government Explorer, old video redirect | All Learn routes, Budget Guide touch navigation, Government Explorer disclosure |
| Reports and figure evidence | Exact report scope and value, publisher link, error and retry, localized evidence and withheld figures | Representative figure evidence page and safe unavailable state for an unpinned report URL |
| Editorial, policies and password/newsletter routes | Statement sections and contact, policy archive round trips, reset and unsubscribe validation and recovery | Page delivery and selected sections |
| Account and operations | Anonymous access redirects across all 18 restricted routes, plus isolated signed-in account, status, users, audit-log, ETL and ingestion scenarios | Anonymous public monitoring only |
| Social admin | Signed-in navigation through every Social workspace in Chromium, component tests for workflows and local browser layout fixtures | Sentry runtime events |

The new budget and report fixtures use synthetic values to detect formatting, measurement and disclosure regressions. The live Audits total compares what the browser displays with what the deployed API returns. Publisher correctness also depends on [source acceptance and reconciliation](2026-11-03-source-acceptance/) in the data pipeline. Check the inventory for representative IDs and explicit gaps. Full authenticated Social workflows, email delivery, provider actions, every record, and every browser or viewport still require additional coverage.

The legacy Chromium suite retains four quarantined cases from [issue #291](https://github.com/Rodgers31/audit_app/issues/291). They name the old county slider, a togglable chart legend, chart zoom and a tooltip for a breakdown absent from the fixture. Active tests exercise the current map selection, chart readouts and how the UI presents unavailable data.

## Production incident workflow

[Production UI checks](../../.github/workflows/production-ui.yml) run once a day at 04:17 UTC on `main`. GitHub Actions can delay scheduled runs. A maintainer can also run the workflow manually from `main`.

Each check uses a fresh anonymous Chromium context. To limit CDN requests, the browser skips images, fonts, media and Next.js link prefetches. It still loads scripts, styles, API data and navigation responses. The checks cover page content and interactions, so use a regular browser to investigate asset rendering. Manual runs and retries add to the daily traffic.

A check that fails twice in a complete run opens or updates one tracked GitHub issue with affected routes, the expected behavior, the test commit and the Actions run. Failed runs retain screenshots, traces and the runner log as artifacts for seven days. A clean run closes the tracked incident. Setup failures remain visible in Actions, and checks that pass on retry are reported in the run without creating an issue. The reporter uses repository-defined check names and expectations in the issue body.

To investigate, open the latest run linked on the issue and download the browser evidence. The Playwright report names the failed assertion. The trace shows its browser and network activity. Run this command from `frontend` with Node 24 and Chromium installed.

```sh
npm exec -- playwright test --config playwright.production-smoke.config.ts --grep audit-headline
```

Sentry emails the AuditGava team for new production issue groups and regressions. [Sentry production incidents](../../.github/workflows/sentry-incidents.yml) checks all three projects every five minutes, subject to GitHub Actions scheduling. It opens one GitHub issue per new production group using its event link, verified release identifier, and recognized route and code location when available. Event messages, user data and raw stack traces stay in Sentry. Closing a GitHub issue retains its deduplication marker.

Set `SENTRY_INCIDENT_READ_TOKEN` as a repository secret with the Sentry Events read scope. Set `SENTRY_INCIDENT_START_AT` to the UTC timestamp from which to file new groups. An operator can dispatch the workflow from `main` to check immediately. Use a uniquely fingerprinted synthetic event with `environment=production` and `auditgava_probe=incident-routing` to test alert and issue delivery.

[Nightly ingestion phase alerts](../../.github/workflows/nightly-phase-alerts.yml) observes the approved writer's completed job and step results. It sends separate production Sentry errors for ingestion, Render API cache refresh, and Vercel page cache refresh. A skipped downstream phase does not create its own incident. Each ticket links to the corresponding GitHub Actions run. Dispatching the observer from `main` sends three labeled synthetic cases through the same reporting path. The test uses fixture results and makes no ingestion or cache requests.
