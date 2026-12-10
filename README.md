# Werkannahme

Open-source software under the [MIT license](LICENSE).

German AI telephone reception for two independently managed businesses. The operator enters and approves business facts, issues private owner invitations, assigns dedicated destinations, and activates or suspends service.

Contracts and payments are separate. The application has no billing integration, trial period, or monthly call quota. It reports usage and provider-reported costs.

## Host the complete product on Vercel

The checked-in configuration serves the public site, Clerk login, owner and operator dashboards, application endpoints and browser voice tools through a Vercel Function. Supabase PostgreSQL stores persistent data and shared security state. Supabase Cron invokes maintenance each minute. Encrypted database snapshots go to private Supabase Storage.

Follow [the full-product deployment guide](docs/full-product-deployment.md) for verified SQLite import, required server environment variables, preserved Clerk identities, DNS, backups and recovery. The existing public installation is [buerohelfer.ai](https://www.buerohelfer.ai). Production Clerk DNS verification and the real Vapi conversation remain acceptance gates until explicitly verified.

`npm run build:landing` remains available as a separate static export. It does not publish the authenticated product. Before publishing a fork, replace the business details, legal text, domain and demo-booking link with your own.

## Run locally

Use Node 24 or later.

1. Run `npm ci`.
2. Set `ADMIN_EMAIL`, `OPERATOR_PHONE`, and `OPERATOR_PASSWORD` for the first startup. Sign in with the email and password. The phone number is contact information and uses international format.
3. Set `APP_DATA_DIR` to a private development directory. Keep production credentials and all runtime data outside Git.
4. Run `npm start`, or `node --env-file=.env scripts/start.mjs` when you have created a private local environment file.
5. Open the reported URL, normally `http://127.0.0.1:8791`.

First startup creates the operator. Remove `OPERATOR_PHONE` and `OPERATOR_PASSWORD` afterward if desired; the account persists. Keep `ADMIN_EMAIL` configured for Clerk operator access. On an existing installation, set `ADMIN_EMAIL` and restart to enable email login for the existing operator. The runtime has private enrollment. Owners accept their invitation, then sign in with the invited email address and their password.

The deployment guide lists production variables. Vercel production requires PostgreSQL, HTTPS, independent webhook and cron secrets, and explicit provider configuration. Production never loads the sibling project's environment.

## Verify

- `npm run verify` runs application, isolation, webhook, delivery, migration, and recovery tests. Set `TEST_POSTGRES_URL` to an isolated local cluster to include actual PostgreSQL checks.
- `npm run verify:ui` starts an isolated app and headless browser, drives the operator and two owners through the real UI, writes evidence under `.audit/ui-verification/`, and removes temporary data.
- `npm run verify:ui:failure-control` must exit nonzero with the planted doctor mismatch. Its evidence remains under `.audit/ui-failure-control/`.

Set `VERIFY_POSTGRES_URL` to an isolated local PostgreSQL cluster to run the browser journeys against a disposable migrated database.

The browser driver uses installed Chrome/Edge when available. Otherwise install Playwright Chromium with `npx playwright install chromium`. The project verification skill is at `.agents/skills/verify/SKILL.md`.

Provider integrations default to disabled. Fixture success and simulated reception/WhatsApp commands do not prove real telephone or messaging operation.

## Operate

Start with the [operator guide](docs/operator-guide.md). Configuration, encrypted backups, clean-instance restore, monitoring, and container instructions are in [operations](docs/operations.md). Provider steps are in [phone setup](docs/phone-setup.md) and [WhatsApp setup](docs/whatsapp-setup.md).

The [production checklist](docs/production-checklist.md) separates verified code from outstanding live acceptance and future customer-specific activation. [Current decisions](docs/launch-decisions.md) records the revised scope and hosting recommendation. The full product is deployed on Vercel with Supabase PostgreSQL; consult the deployment acceptance record for remaining live checks.
