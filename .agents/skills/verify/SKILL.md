---
name: verify
description: Drive the Werkannahme operator and owner browser application with isolated Playwright accounts, verify business lifecycle and tenant boundaries, and capture local evidence before shipping UI changes.
---

# Verify Werkannahme

## Launch

Use Node 24 or later. Run `npm ci`, then `node scripts/verify-ui.mjs` from the repository root. The command starts the actual application on an ephemeral localhost port with a new temporary SQLite database. It creates a temporary operator through the normal bootstrap configuration. It does not use the reference project's credentials or data.

The command uses an installed Chrome or Edge on Windows. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` for another installed Chromium executable. If none is installed, run `npx playwright install chromium` before the command. Do not start a second server or drive the user's existing browser session.

The command prints `PASS doctor` when `/api/health` succeeds and the real private login form is usable. It then prints one result for every mapped step.

## Doctor

The driver checks the real `/api/health` response, the landing image and scroll motion, the reduced-motion fallback, and the rendered `#auth-form`. It verifies that public registration is absent. It logs in through that form and requires `#create-business-form` before driving operator actions.

If the doctor fails, inspect `.audit/ui-verification/result.json` and `failure.png`. Do not bypass authentication or use internal database setters to get past a failure.

## Drive

Run `node scripts/verify-ui.mjs`. It exercises all 14 named steps. The feature map is in [features/README.md](features/README.md).

Mutations use browser controls. Read-only authenticated HTTP requests verify saved business state and cross-tenant denials. Profile setup uses the visible sample-data button, saves edited facts, and explicitly approves the saved version. Calls and WhatsApp commands use the application's clearly labelled simulators. Number assignment is a local mapping to a fictional provider ID.

Run `node scripts/verify-ui.mjs --fail-control` to prove the doctor rejects a planted wrong expectation. This command must exit with status 1 and record `200 !== 418` in `.audit/ui-failure-control/result.json`. An unexpectedly green control is a failure of the driver.

## Evidence

The passing run writes these artifacts outside Git:

- `.audit/ui-verification/result.json` records expected step names, actual steps, each exit code, result, cleanup, and unexpected browser network attempts.
- `.audit/ui-verification/owner-browser-demo-permission.png` shows actionable microphone-denial feedback.
- `.audit/ui-verification/owner-browser-demo-active.png` shows the browser audio fixture in its active state.
- `.audit/ui-verification/landing-workshop.png` and `landing-workshop-mobile.png` show the generated workshop panel.
- `.audit/ui-verification/operator.png` shows the two-business operator dashboard.
- `.audit/ui-verification/operator-mobile.png` shows the operator dashboard at 390 pixels.
- `.audit/ui-verification/owner-whatsapp-setup.png` shows the saved recipient and connection requirements.
- `.audit/ui-verification/owner-whatsapp-simulator.png` shows the isolated owner command simulator.

Read `result.json` after cleanup. Require `passed: true`, `completedSteps: 14`, `expectedCount: 14`, `cleanedUp: true`, and no unexpected external browser requests. Inspect the screenshots for usability. A matching screenshot or passing local test does not prove a real phone call, WhatsApp delivery, hosted HTTPS deployment, or carrier forwarding.

The driver disables voice webhooks, WhatsApp webhooks, delivery, and scheduled backups. It clears provider credentials for its process and points credential loading at a nonexistent file inside the temporary directory. Each browser context blocks requests outside the isolated localhost origin. The demo step also checks microphone-denial feedback and actual AudioWorklet capture/playback with a synthetic microphone and a local transport fixture. It asserts that ending releases the microphone and closes the socket. This fixture does not connect to Vapi or prove an AI conversation. Provider-side fixture tests remain in `npm run verify`.

## Cleanup

The driver's `finally` block closes the browser it created, closes its application, removes its own temporary directory, and restores process environment variables. Evidence remains under `.audit/` on both success and failure. Never kill processes by name or remove the user's `.local/` directory.

## Helpers

- `node scripts/verify-ui.mjs` launches, checks, drives, captures evidence, and cleans up.
- `node scripts/verify-ui.mjs --fail-control` proves failure detection and cleanup.
- `npm run verify` runs application and provider-fixture checks without live calls or messages.

The local driver was exercised with an installed Chrome, a temporary operator, two fictional owners, disabled provider delivery, and temporary SQLite storage. These substitutions remain separate from production acceptance. Use `/maintain-verification-skill` when the product's user journeys change.

## PostgreSQL migration checks

Set `VERIFY_POSTGRES_URL` to an owned isolated local PostgreSQL cluster before running the browser driver. It refuses non-loopback hosts, creates a disposable database, imports its temporary SQLite bootstrap records with the production migration tool, drives the same 14 journeys against PostgreSQL, and drops only that fixture database during cleanup. The report names the database engine. Do not set `DATABASE_URL` to deployed state for this driver.

Set `TEST_POSTGRES_URL` to the isolated local cluster when running `npm run verify` to include actual PostgreSQL migration, concurrent admission, idempotency, backup restoration, scheduled-phase failure and source-refresh checks. Without this variable the two PostgreSQL suites explicitly skip. Public Clerk login, deployed data persistence and real Vapi conversation remain separate acceptance checks.
