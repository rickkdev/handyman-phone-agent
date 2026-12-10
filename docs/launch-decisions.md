# Current launch decisions

Updated 10 December 2026. This supersedes the earlier unapproved trial, price, usage-allowance, and billing proposals.

## Operator decisions

- Build the code first. The provider is LunikLabs GmbH, Neuer Wall 10, 20354 Hamburg. Production account details still need confirmation.
- Contracts and payments remain outside the application. Do not add Stripe, invoice management, payment gates, trials, or automatic overage charges.
- Accept forwarded calls without a monthly application quota. Show usage and provider-reported costs so the operator can monitor exposure.
- Keep operational limits on individual call duration and simultaneous calls. These do not guarantee account spending limits.
- Do not infer deployment, number changes, calls, or WhatsApp messages from this instruction. External actions remain separately authorized under AGENTS.md.

## Hosting recommendation

Keep the existing single-process Node application and SQLite on persistent storage for the first two businesses. Production configuration and an optional Docker artifact are prepared. The public landingpage will use Vercel and `https://buerohelfer.ai`; see [landing launch instructions](landing-launch.md). This static build does not host the customer application, and no deployment is authorized by the implementation request.

Supabase Free currently includes a 500 MB database and pauses projects after a week of inactivity. It is suitable for development but adds a PostgreSQL migration to this SQLite application and does not replace its Node server unchanged. Capacity alone does not establish an always-available telephone webhook. Do not migrate merely to add a free database.

Sources checked on 7 December 2026: [Supabase billing and limits](https://supabase.com/docs/guides/platform/billing-on-supabase), [project pausing](https://supabase.com/docs/guides/platform/free-project-pausing), [Edge Functions limits](https://supabase.com/docs/guides/functions/limits).

The earlier Render proposal remains an option, not an accepted purchase. Published Starter compute is USD 7 per month and persistent storage USD 0.25 per GB per month. A supplied HTTPS hostname avoids a domain purchase. Host access, actual resource selection, proxy trust, restart behavior, and backups must be verified before deployment. [Render compute and storage](https://render.com/hosting/mysql), [persistent disks](https://render.com/docs/disks).

## Provider costs and access

These are vendor tariffs and observed account facts, not a quotation to a customer or measured margins.

- Vapi publishes USD 0.05 per minute hosting plus model/speech/provider charges. Managed providers avoid requiring a standalone LLM key. The existing configured model/voice still needs live validation. [Vapi pricing](https://vapi.ai/pricing).
- Twilio German local numbers list at USD 1.35 per month with USD 0.01 per incoming minute, subject to eligibility and inventory. Forwarding at the customer's carrier is additional. No numbers have been acquired. [German tariffs](https://www.twilio.com/en-us/voice/pricing/de), [eligibility](https://www.twilio.com/en-us/guidelines/de/regulatory).
- Twilio WhatsApp lists USD 0.005 per incoming or outgoing message plus applicable Meta fees. Account approval, opt-in, templates, and recipient country affect actual costs. [WhatsApp pricing](https://www.twilio.com/en-us/whatsapp/pricing).
- Backup storage, host charges, currency conversion, taxes, and support time are additional. There is no agreed spending allowance yet.
- Earlier read-only checks found Twilio active with USD 18.85 and no registered WhatsApp sender. Vapi reference-number access worked, but organization access returned 401, so current credit is unverified. ElevenLabs reported active pay-as-you-go access with 0 of 10,000 characters used. Do not interpret these as current entitlement, test authorization, or spending caps.
- Production uses injected server-side secrets and never reads the reference environment. No reference number, assistant, webhook, or credential file was changed.

## What remains before external execution

Code and local verification can proceed without another account or paid request. The operator will later choose a host for the customer application, supply credentials through secure entry, and approve a concrete deployment.

Before enabling telephone or WhatsApp traffic, identify dedicated project resources, funded accounts, sender eligibility, approved templates, controlled participants, and permitted real-test spending. A new credit card does not itself configure these resources.

No customer-specific activation can be completed until that customer's facts, consent, phone provider, and forwarding access exist. Business activation in the dashboard and changes at a carrier remain separate actions.
