# Launch decisions awaiting operator response

Prepared 7 December 2026. This is the pre-implementation checkpoint requested by the operator. Resource proposals, prices, trial limits, and permissions below are not approvals. The application is not production-ready.

## Observed access and product state

The repository is a dependency-free Node application with SQLite, password sessions, tenant-scoped records, approved profile versions, callback requests, a local reception simulator, and a WhatsApp command simulator. Signed provider webhook handlers exist. There is no delivery worker, operator dashboard, business lifecycle, payment record, production runtime, backup implementation, or reusable browser verification driver.

`npm run verify` passed on 7 December before changes. This proves local behavior and provider fixtures only. `node scripts/provider-audit.mjs` completed read-only provider checks and confirmed the reference environment file's hash was unchanged. No reference number, assistant, or webhook was changed.

Server-side credential presence checks found Twilio account credentials, Vapi access, and ElevenLabs access. No values were displayed. The current process has no Render, AWS, Hetzner, Railway, or Stripe credential variables, public origin, or backup encryption key. This does not rule out accounts or browser sessions elsewhere.

Additional read-only account checks observed these results:

- Twilio account GET returned 200, Full and active. Balance GET returned USD 18.85. The reference number is an in-use US local number and is excluded from all new resource proposals.
- Twilio WhatsApp Senders v2 returned an empty sender list without another page.
- Vapi reference phone-number GET returned 200. Organization GET returned 401. Current credit and concurrency entitlement remain unverified. A historical text request returned 402; no new paid AI request was attempted.
- ElevenLabs subscription GET returned 200, active pay-as-you-go, character count 0, and character limit 10,000. This is not a monetary cap, voice licensing check, or proof of usable German telephone quality.

## Proposed resources

Use one Node process with the delivery worker and scheduled operations in the same service. Keep SQLite on persistent storage. Do not add Redis, PostgreSQL, a separate worker service, Stripe subscriptions, or customer-branded WhatsApp senders for this pilot.

- **Application.** Render paid Starter web service in Frankfurt, subject to availability, with a 1 GB persistent disk. Published compute is USD 7 per month and disk USD 0.25 per GB per month. Use the allocated `onrender.com` HTTPS hostname initially. No domain purchase is required. Memory sufficiency must pass the actual acceptance workload. Persistent-disk deployments have restart limitations; this proposal makes no zero-downtime promise. [Render compute and disk prices](https://render.com/hosting/mysql), [web services and public URLs](https://render.com/docs/web-services), [persistent disks](https://render.com/docs/disks).
- **Independent backup.** A private Backblaze B2 bucket in an available EU region, containing application-encrypted consistent SQLite backups. Keep the recovery key separately under operator control. Proposed budget is USD 1 per month for a small pilot. Published storage is USD 6.95 per TB per 30 days, billed by usage; restoration traffic and actual retention must be checked. The USD 1 amount is a budget proposal, not a quoted flat plan. [B2 pricing](https://www.backblaze.com/cloud-storage/pricing).
- **Voice.** Existing Vapi account on usage pricing with supported managed speech, model, and voice providers. Vapi publishes USD 0.05 per minute hosting plus model/provider costs. Its public calculator currently shows Deepgram and ElevenLabs components; it does not prove this account's model access or credit. Validate the existing configured model and voice before retaining them. No additional standalone LLM key or ElevenLabs subscription is assumed. [Vapi pricing](https://vapi.ai/pricing), [provider keys](https://docs.vapi.ai/customization/provider-keys).
- **Telephone numbers.** Propose at most two new dedicated German local voice destinations for isolated controlled trials and one own-brand WhatsApp sender number. Twilio publishes USD 1.35 per month for German local numbers and USD 0.01 per minute inbound voice. Three eligible local numbers would cost USD 4.05 per month in rental. This is conditional on inventory, end-user identity, address eligibility, OTP capability, and account approval. Do not buy a USD 30 mobile number or an alternative-country number without revising the approval. Unused numbers already owned by the operator can replace purchases only when their ownership and lack of other use are confirmed. [German tariffs](https://www.twilio.com/en-us/voice/pricing/de), [German regulatory requirements](https://www.twilio.com/en-us/guidelines/de/regulatory), [Vapi Twilio import](https://docs.vapi.ai/phone-numbers/import-twilio).
- **WhatsApp.** One Werkannahme sender for owner notifications and narrow deterministic account commands. Twilio charges USD 0.005 per incoming or outgoing message plus applicable Meta fees. Budget depends on recipient country, approved template category, service window, and actual message count. Production requires Meta portfolio administration, an eligible sender, OTP access, and approvals. A newly created portfolio requires business verification before production under Twilio's current guide. [Pricing](https://www.twilio.com/en-us/whatsapp/pricing), [Self Sign-up](https://www.twilio.com/docs/whatsapp/self-sign-up), [opt-in requirements](https://www.twilio.com/docs/whatsapp/api).
- **Monitoring.** Prepare an authenticated operations view and an external HTTPS health check with an operator alert destination. An existing monitor or an acceptable free monitoring tier avoids another paid subscription. External outage notification remains unproven until an account and alert destination are selected and exercised.

These are tariffs and budget assumptions, not measured operating costs. Taxes, currency conversion, forwarded carrier legs, provider overages, and support time are additional. Reserve EUR 100 total for initial provisioning and controlled tests and EUR 75 per month for the two-business pilot as proposed approval ceilings. These are separate initial and recurring allowances. Existing credit is not authorization to spend it. Provider billing can lag; local quotas and alerts cannot guarantee a global invoice ceiling across independent vendors. Stop before a quoted action would exceed the approved allowance.

Within the initial allowance, propose a Vapi top-up of at most USD 20 and a Twilio top-up of at most USD 10 only if needed. Disable automatic recharge only with permission because the existing accounts also serve the protected reference project. Otherwise leave account settings unchanged and report the existing recharge exposure. Proposed controlled acceptance limits are 12 inbound test calls, 60 connected minutes total, and 50 outbound WhatsApp messages to the two consenting test owners. Inbound owner commands and required OTP verification are additional permitted test interactions only if explicitly approved. No automated outbound test call is proposed. Production template acceptance includes a real send after the recipient's 24-hour service window closes.

## Practical alternatives and approval dependencies

Local forms, profile review, operator controls, migrations, backup and restore logic, delivery fixtures, and the verification driver can be built without purchasing resources or consuming AI credit. Manual invoices avoid payment API keys. A host-provided HTTPS address avoids DNS and domain spending.

An existing suitable server can replace Render if the operator supplies access. Hetzner is another viable host but needs server administration and a stable HTTPS hostname. Direct Meta messaging avoids Twilio's per-message component but adds integration and still needs business approval, templates, and Meta fees. Replacing Vapi with a custom audio stack increases implementation scope and still incurs carrier, model, and speech charges. Neither is the recommended first launch.

Twilio Sandbox can prove controlled real messaging after recipients join. Its sessions expire after three days and its templates are constrained. Sandbox evidence cannot satisfy production sender approval or the required custom template outside the service window. A phone call does not open a WhatsApp service window. [Sandbox restrictions](https://www.twilio.com/docs/whatsapp/sandbox), [template approval and sending](https://www.twilio.com/docs/content/create-and-send-your-first-content-api-template).

The proposed WhatsApp channel is an own-brand service for owners, with no general-purpose AI chat. Own-brand Self Sign-up is the proposed path. Customer-branded senders require a separate Tech Provider assessment. Meta retains discretion over AI-provider classification, and sender approval must be checked rather than inferred. [Tech Provider guide](https://www.twilio.com/docs/whatsapp/isv/tech-provider-program/integration-guide), [WhatsApp Business Solution Terms](https://www.whatsapp.com/legal/business-solution-terms/).

## Commercial defaults requiring confirmation

- Price EUR 100 per business per month before applicable VAT, only if this matches the operator's tax status and target market. Confirm whether the intended price is net or tax-inclusive and whether VAT registration or an exemption applies. Do not infer tax treatment from language or location.
- Monthly advance invoice with bank transfer. Operator records receipt, invoice reference, and paid-through date. No automatic collection. Activate only after receipt, then assist forwarding. Proposed due date is seven days after invoice; suspend new AI calls when paid-through expires unless the operator records an extension.
- Include 100 connected AI minutes per business per month and 200 owner-channel messages counting inbound and outbound, subject to measured costs before selling. Maximum call duration five minutes, one simultaneous call per business, and two across the application. Meter provider-billed rounding explicitly. These limits are proposals, not established margins.
- No automatic paid overage. Notify at 80 percent and stop admitting AI calls at the limit. Use the customer's agreed carrier fallback. Additional allowance requires an explicit recorded agreement and operator update. Do not sell unlimited usage at this price.
- Trial expires after seven days or 20 connected minutes, whichever occurs first. Use approved business facts and one dedicated destination. No forwarding changes during a direct-number trial. Expiry and stop behavior must be demonstrated.
- Proposed retention is 30 days for call summaries, callback personal data after closure, and message content; 90 days for redacted operational events; seven daily plus 24 hourly encrypted backups. Disable call recordings. Provider transcript/log retention and backup deletion effects require a separate verified inventory. The operator must identify the legal entity and responsible reviewer before live personal-data processing.

## Consolidated response needed before implementation

Confirm or replace the defaults above and supply non-secret account details and permissions in one response:

1. Target country, currency, net or gross price, tax status, included usage, overage stop policy, trial limits, and manual advance invoicing.
2. Hosting choice, host-provided address or owned domain, hosting account availability, backup account availability, and who receives monitoring alerts.
3. Permission to use existing Twilio, Vapi, and ElevenLabs accounts for dedicated project resources; current Vapi funding status; approved top-ups, test allowance, recurring ceiling, and whether automatic recharge is disabled.
4. Legal entity or sole trader identity, business address and contact, trading name, public website if any, invoice payment details, and who approves privacy and provider agreements. Identity documents belong in provider forms, not Git or chat.
5. Meta portfolio and administrator access, verification status, eligible unused WhatsApp sender number and OTP access, own-brand sender choice, and whether Sandbox is allowed during production approval.
6. Two controlled owner WhatsApp recipients and a controlled caller, with their consent, country and telephone capabilities. Confirm availability to join the sender, receive messages, and perform inbound calls. One verified recipient number cannot stand in for two isolated owners.
7. Explicit permissions for creating the named host, backup bucket and monitor; deploying this application; acquiring up to the stated eligible numbers; importing and configuring only those new numbers; sender registration; utility-template submission; and agreed synthetic retention/restore drills. Account terms or identity attestations requiring the operator remain attended steps.
8. Explicit permission for controlled real calls and messages, approved recipients, call/minute/message caps, and whether any automated outbound test call is permitted. Default is owner-initiated inbound calls only. No prospect contact, customer charge, migration, or future customer forwarding change is included.

Use secure secret-entry cards for credentials after account selection. Never paste passwords, API keys, OTPs, bank-access credentials, or identity documents into chat. Public business and payment information should be stored privately where appropriate; do not put it into committed documentation.

## Delivery units after the response

1. Create the reusable application driver and capture the local baseline, including an intentional failure control. Build runtime configuration and restore tooling before live features.
2. Add operator and owner authorization, private enrollment, trial and paid lifecycle, usage reservations, payment records, and audit events. Remove the unused AI onboarding-call offer.
3. Add dedicated number management, bounded inbound call handling, final-report reconciliation, and provider-independent fallback instructions.
4. Add durable WhatsApp delivery, consent, templates, retries, ambiguous-send reconciliation, delivery status, and owner commands.
5. Complete retention, export, backup upload, restore drill, monitoring, recovery, and short operator/onboarding guides.
6. After approved provisioning, deploy to HTTPS and run the complete driver against two fictional businesses with authorized real calls and messages. Verify limits, isolation, restart, delivery failures, recovery, and template use outside the service window. Record external approvals that remain pending.

Run `npm run verify` before every application commit. Inspect staged content, commit and immediately push each completed unit, then verify clean status and equal local/upstream heads. Live results must name the deployed revision. Recruitment readiness remains closed until live acceptance passes. Real customer activation remains closed until each customer's own onboarding and carrier checks pass.
