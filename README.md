# Werkannahme

Open-source software under the [MIT license](LICENSE).

German AI telephone reception for two independently managed businesses. The operator enters and approves business facts, issues private owner invitations, assigns dedicated destinations, and activates or suspends service.

Contracts and payments are separate. The application has no billing integration, trial period, or monthly call quota. It reports usage and provider-reported costs.

## Host the private website

Run the authenticated Node.js application with persistent storage. The website requires login and an approved email address. Static hosting cannot enforce this access rule. `npm run build:landing` therefore refuses to create a public export. The old static Vercel configuration is not a supported deployment path.

## Approve website visitors

1. Sign in with the operator account at `/Admin` (or `/admin`).
2. In **Website-Zugang**, enter an email address and select **E-Mail freigeben**.
3. Ask the visitor to sign in at `/login` with that email address.

Visitors use Clerk with a verified primary email address. Configure Clerk sign-in and sign-up before granting access to people without business accounts. Adding an email does not send an invitation or create a business account. Website approval grants access to the landing and legal pages. Business data remains restricted to its owner and the operator.

Select **Zugang entziehen** to revoke access, including existing sessions on their next request. The operator always retains access. New businesses created by the operator receive website approval automatically. Existing owners must be added to the allowlist. Without Clerk, local sign-in is available to existing operator and invited owner accounts.

## Run locally

Use Node 24 or later.

1. Run `npm ci`.
2. Set `ADMIN_EMAIL`, `OPERATOR_PHONE`, and `OPERATOR_PASSWORD` for the first startup. Sign in with the email and password. The phone number is contact information and uses international format.
3. Set `APP_DATA_DIR` to a private development directory. Keep production credentials and all runtime data outside Git.
4. Run `npm start`, or `node --env-file=.env scripts/start.mjs` when you have created a private local environment file.
5. Open the reported URL, normally `http://127.0.0.1:8791`.

First startup creates the operator. Remove `OPERATOR_PHONE` and `OPERATOR_PASSWORD` afterward if desired; the account persists. Keep `ADMIN_EMAIL` configured for Clerk operator access. On an existing installation, set `ADMIN_EMAIL` and restart to enable email login for the existing operator. The runtime has private enrollment. Owners accept their invitation, then sign in with the invited email address and their password.

The example environment file describes production variables. It is a template, not usable credentials. Production requires HTTPS, persistent storage, an independent webhook secret, and explicit provider configuration. Production never loads the sibling project's environment.

## Verify

- `npm run verify` runs application, isolation, webhook, delivery, migration, and recovery tests.
- `npm run verify:ui` starts an isolated app and headless browser, drives the operator and two owners through the real UI, writes evidence under `.audit/ui-verification/`, and removes temporary data.
- `npm run verify:ui:failure-control` must exit nonzero with the planted doctor mismatch. Its evidence remains under `.audit/ui-failure-control/`.

The browser driver uses installed Chrome/Edge when available. Otherwise install Playwright Chromium with `npx playwright install chromium`. The project verification skill is at `.agents/skills/verify/SKILL.md`.

Provider integrations default to disabled. Fixture success and simulated reception/WhatsApp commands do not prove real telephone or messaging operation.

## Operate

Start with the [operator guide](docs/operator-guide.md). Configuration, encrypted backups, clean-instance restore, monitoring, and container instructions are in [operations](docs/operations.md). Provider steps are in [phone setup](docs/phone-setup.md) and [WhatsApp setup](docs/whatsapp-setup.md).

The [production checklist](docs/production-checklist.md) separates verified code from outstanding live acceptance and future customer-specific activation. [Current decisions](docs/launch-decisions.md) records the revised scope and hosting recommendation. No production service has been deployed.
