# Production checklist for the first two design partners

Updated 7 December 2026. Goal: make Werkannahme ready to demonstrate and sell, then activate two companies without rebuilding the product. WhatsApp summaries and owner commands are required at launch. No partners, domain, or production hosting have been selected.

This is an execution plan. An unchecked item is unfinished. Local simulations and provider fixtures do not establish production readiness. No deployment, purchase, registration, call, or message is authorized by this document.

## Customer journey and release boundary

The operator phones prospects personally. Remove the proposed AI onboarding-call flow from the launch UI. Business information is entered by the operator and reviewed with the owner before approval. An interested prospect receives a private business-specific trial, not access to a shared public demo account.

- [ ] Operator creates a private business and expiring owner invitation through the dashboard. No manual SQL or source edits are required.
- [ ] Operator enters business facts, reviews them with the owner, and records the approved version. Trial routing remains disabled until approval.
- [ ] Owner calls that business's assigned real trial destination. AI disclosure, honest unknown answers, saved summaries, provisional callbacks, and tenant isolation pass real acceptance.
- [ ] Trial expiry and cumulative usage limits are visible and enforced before admitting another call. Reserve capacity for admitted calls and bound their duration so concurrent calls cannot exceed the agreed budget.
- [ ] Operator records acceptance, agreed monthly price and usage policy, invoice reference, payment receipt, and paid-through date. No automatic charge is made.
- [ ] Operator activates service through the dashboard after approval and payment. Activation and forwarding verification are separate recorded states.
- [ ] Operator helps the owner configure unanswered-call forwarding, saves the previous carrier settings, exercises acceptance and rollback, and records owner sign-off.
- [ ] Owner manages business drafts, version approval, and callbacks through real WhatsApp and the dashboard. Delivery failures remain visible to the operator.
- [ ] Operator can suspend a business immediately through the dashboard. Suspension blocks new AI calls and shows instructions to restore previous carrier handling. It never silently claims to disable the owner's carrier forwarding.

Recruitment readiness requires a real HTTPS deployment and the complete journey exercised with two isolated fictional businesses and controlled recipients. Each future customer's facts, identity, consent, payment, number assignment, and carrier forwarding acceptance remain customer-specific gates. No customer exists yet.

The consolidated commercial decisions, concrete resource proposal, current read-only account observations, and authorization boundaries are in [launch decisions](launch-decisions.md). All proposed defaults there remain unapproved until the operator answers.

## The launch contract

- [ ] A prospect can try a dedicated demonstration number with fictional business information and receive a real German AI conversation.
- [ ] A verified owner receives real WhatsApp summaries and can inspect callbacks, edit business knowledge, and explicitly approve changes through WhatsApp.
- [ ] Each company keeps its business number. Agreed unanswered-call forwarding sends calls to its own assigned AI destination.
- [ ] Callers receive approved facts, clear AI identification, and provisional callback requests. The agent never promises a confirmed job appointment.
- [ ] Each owner sees only their company's records. Unknown phone numbers cannot claim an account or company.
- [ ] Failures are visible to the operator. Owners have a tested way to stop forwarding and return to their previous phone handling.

Keep manual, assisted onboarding and the internal callback calendar for this release. Defer subscriptions, automated number purchasing, outbound onboarding calls, external calendar synchronization, and customer-branded WhatsApp senders. These do not block the central workflow.

## What exists today

- Working local dashboard, password accounts, approved business profiles, callback calendar, SQLite persistence, reception simulation, and WhatsApp simulation.
- Prepared Vapi assistant and webhook handlers, signed Twilio webhook handling, safe WhatsApp linking, and audio transcription adapter.
- Outgoing jobs are blocked. No production delivery worker or connected phone routing exists. Integration status does not establish live connectivity.
- Required development credentials are present for Twilio, Vapi, and ElevenLabs. Read-only checks on 7 December confirmed an active Full Twilio account with USD 18.85 balance and no WhatsApp senders. ElevenLabs reports active pay-as-you-go access with 0 of 10,000 characters used. These observations do not establish production entitlements or a total spending cap. Vapi phone-number GET succeeded; organization GET returned 401, so current Vapi credit remains unverified.
- The last recorded real Vapi text test on 3 December returned HTTP 402. Synthetic ElevenLabs transcription succeeded. Both observations are historical, not current quota checks.
- `npm run verify` passed all 48 local tests on 7 December. See [verification](verification.md) and [integration evidence](integrations.md).

## Requirements, blockers, and alternatives

| Work | Requirements | What we can do without them | Production alternative or limitation |
| --- | --- | --- | --- |
| Public application | Always-on host, persistent disk, stable HTTPS hostname, operator access, funded hosting account if necessary | Prepare runtime, proxy configuration, deployment files, and restore procedure locally | Existing suitable server or a stable host-provided HTTPS hostname can avoid a new server or domain purchase. No server exists yet. Sleeping or ephemeral hosting is unsuitable. |
| Vapi voice | Existing `VAPI_API_KEY`, usable account credit, supported model, German transcription and voice, adequate concurrency | Build routing, failure handling, tests, and approved profiles with fixtures | Vapi-managed providers can avoid separate LLM and transcription keys. Bring-your-own keys move provider billing; they do not remove Vapi hosting charges or guarantee that HTTP 402 disappears. |
| Business knowledge setup | Owner's approved information | Form entry and assisted setup work without AI credit | Skip AI text extraction at launch. This removes its Vapi Chat blocker, not the credit needed for live voice. |
| Voice notes | Existing `ELEVENLABS_API_KEY`, usable quota, transfer permission | Text commands and forms work without transcription | Defer voice notes if quota is unavailable. Actual phone speech still needs a working voice pipeline. Evaluate a different supported voice only if the current one fails price or quality checks. |
| Telephone routing | Dedicated demo destination; later one assigned destination per company; provider credentials, number rights, credit, forwarding access | Prepare assignment tools, synthetic webhook tests, and per-carrier setup sheets | Use an existing unused, authorized number if one exists. Otherwise acquire compliant numbers. Assess existing carrier or SIP options separately. Browser voice can test conversation quality, but cannot prove telephone forwarding. |
| WhatsApp | Funded Twilio messaging account, brand-owned sender, Meta Business Portfolio admin access, OTP access, required approvals, opt-in, approved templates | Build worker, commands, consent, template selection, and status handling with fixtures | One Werkannahme sender can serve the two owners. Confirm eligibility for our own-brand use case. Customer-branded senders require a separate ISV/Tech Provider assessment. Sandbox is test-only for this plan. |
| Owner access | Verified enrollment, private invite, password, recovery procedure | Implement invitation and operator-assisted recovery without an SMS API | Confirm ownership through an agreed independent channel. Do not equate entering a phone number with verification. WhatsApp linking can prove possession after the account's owner identity is established. |
| Storage and operations | Persistent volume, encrypted off-host backups, monitoring destination, responsible operator | Implement migrations, consistent backups, restore drills, and local alerts without vendor keys | One application process with SQLite is a proposed pilot topology. Validate actual overlap before launch; no database rewrite is assumed. Backups must survive loss of the host. |
| Agreements and privacy | Legal business identity, partner terms, data-processing review, provider terms, retention policy | Prepare data inventory, deletion/export tools, and draft onboarding documents | Manual agreements are acceptable operationally for two partners. They do not replace the required legal/privacy assessment or provider approvals. |

Do not paste secrets into the checklist or chat. Supply production secrets through the selected host's secret mechanism. Production must not depend on the sibling project's `.env`, database, number, assistants, or webhooks. Existing credentials may be used only within their authorized account scope; new scoped credentials are preferable where supported.

### Spending decisions

- [ ] Check current Vapi billing status and the cause of HTTP 402. Record the result without account identifiers. The published offer of starter credit does not establish credit available on this account.
- [ ] Confirm Twilio balance, country permissions, number availability, forwarding charges, and WhatsApp eligibility. Confirm ElevenLabs quota if its voice or transcription is selected.
- [ ] Choose a host and hostname. Obtain its current quote for compute, persistent disk, backups, and monitoring. Prefer a simple single-process setup for the pilot.
- [ ] Agree a capped test budget and monthly operating budget before paid tests. Configure provider limits where supported, application limits, alerts, and a fallback. Alerts alone are not hard spending caps.
- [ ] Calculate the total from actual usage and selected tariffs: hosting + storage/backups + destination-number rental + carrier forwarding + telephone minutes + Vapi hosting + model/transcription/voice + WhatsApp messages/templates + taxes.

Vapi currently publishes a $0.05/min hosting charge on usage-only pricing, with model costs additional. Its provider-key documentation explains separate provider billing. Twilio currently publishes $0.005 per incoming or outgoing WhatsApp message plus applicable Meta template fees. These are components, not an all-in quote. Recheck before spending. [Vapi pricing](https://vapi.ai/pricing), [provider keys](https://docs.vapi.ai/customization/provider-keys), [Twilio WhatsApp pricing](https://www.twilio.com/en-us/whatsapp/pricing).

There is no established zero-cost route to reliable public telephone and WhatsApp service here. We can complete most implementation without new keys or credit. Hosting, carrier service, AI usage, and production messaging still need usable accounts and funding. Replacing Vapi with a custom voice stack or Twilio with direct Meta integration is additional engineering, not a proven shortcut for this launch.

## Delivery order

The IDs below are proposed delivery units, not existing PR numbers. Create actual PRs during execution. Units may be developed with fixtures before paid live checks, but they must not be declared launch-ready until their live gates pass.

Dependency graph: P1 -> P2 -> P3. P4 and P5 depend on P1/P2/P3 and can branch independently from that shared trunk. P6 depends on P2 and the final data flows in P4/P5. P7 waits for P1 through P6. Account funding, hosting selection, and WhatsApp registration preparation can proceed alongside coding. P8 starts only when a real partner exists.

For application units, run `npm run verify` and focused tests before committing. Push each commit immediately. For performance checks, record the trunk baseline on the same host and workload before comparing changes. The bounds below are proposed acceptance targets, not measurements. Record absolute results as well as regressions; never average away a failed call or a wrong-tenant event.

### P1. Prepare the public runtime

- [ ] Dependencies: select host topology and hostname; obtain operator access. Deployment remains separately authorized.
- [ ] Files: `src/config.mjs`, `src/server.mjs`, `scripts/start.mjs`, new deployment configuration, `docs/operations.md`.
- [ ] Implement production configuration validation, explicit host binding, trusted proxy handling, HTTPS origin/cookies, persistent paths, readiness, graceful shutdown, and secret injection.
- [ ] Verify login rate limits distinguish real clients behind the selected proxy and reject forged forwarding headers. Current limits use socket addresses; the proxy must not make all users share one login bucket.
- [ ] Result: the deployment artifact boots without the reference checkout and rejects missing production configuration.
- [ ] Unit gate: invalid configuration, proxy trust, host/origin restrictions, and secure session tests pass.
- [ ] Live gate: after deployment authorization, open the real HTTPS site on a phone; log in, approve a profile, restart the service, and recover the same profile/session behavior without secret exposure.
- [ ] Performance gate: healthy local endpoints stay below 1 second p95 at four concurrent synthetic clients; exclude provider latency and record errors. This is a proposed probe, not proof of call capacity.

### P2. Make data durable and operations recoverable

- [ ] Dependencies: P1; persistent disk and independent backup destination selected.
- [ ] Files: `src/db.mjs`, new migration/backup scripts, `docs/operations.md`, persistence tests.
- [ ] Add versioned schema migrations, consistent SQLite backups, encrypted off-host copies, restore checks, restart supervision, disk checks, redacted logs, and health/queue alerts.
- [ ] Result: deployment and host replacement preserve accounts, approved profiles, callbacks, pending jobs, and stable secrets. Keep one application process until concurrency evidence supports another topology.
- [ ] Unit gate: migrate a copy of the previous schema; preserve records and tenant boundaries. Exercise failed migration and failed backup paths.
- [ ] Live gate: restore a populated synthetic backup onto a clean instance; compare records and exercise login and callback updates. Do not restore over real partner data during this drill.
- [ ] Performance gate: proposed backup interval at most one hour, recoverable data age at most one hour, clean-instance recovery within one hour. Measure write availability during backup. These are pilot recovery targets requiring acceptance.

### P3. Restrict access and support assisted onboarding

- [ ] Dependencies: P1/P2; operator identity-verification and recovery procedure agreed.
- [ ] Files: `src/auth.mjs`, `src/server.mjs`, `src/db.mjs`, `public/app.js`, `public/index.html`, authentication tests.
- [ ] Replace public self-enrollment for the pilot with private, expiring invitations or operator provisioning. Add verified ownership, session revocation, assisted password recovery, and a recorded administrator audit trail.
- [ ] Add operator dashboard controls for business creation, editing and review, private trial provisioning, number assignment, activation, suspension, trial limits, and payment records. Record who changed lifecycle state and why.
- [ ] Separate operator authority from owner access. Owners cannot extend trials, mark invoices paid, assign provider numbers, activate service, or inspect other businesses.
- [ ] Replace the AI onboarding-call request panel with the assisted entry and review journey. Outbound sales calls remain the operator's own activity.
- [ ] Enforce the agreed lifecycle through dashboard, voice, and delivery boundaries. Expired and suspended businesses cannot bypass limits through an old session or provider retry.
- [ ] Result: only invited owners can enroll, and recovery cannot be requested by merely knowing a phone number.
- [ ] Unit gate: stolen/expired/reused invitations, number claims, unauthorized recovery, session revocation, and cross-tenant access fail safely.
- [ ] Live gate: enroll two fictional companies through the real UI. Recover one account and revoke its old session. Confirm the other remains isolated.
- [ ] Performance gate: existing login/profile operations meet the P1 bound under the same synthetic load; verify one client's throttling does not lock out the other.
- [ ] Owner review gate: approve invitation, recovery, consent, and integration-status screens before merging interaction changes.

### P4. Connect actual German inbound reception

- [ ] Dependencies: P1/P2/P3; Vapi credit, supported providers/models, and a separately authorized destination number.
- [ ] Files: `src/assistant.mjs`, `src/webhooks.mjs`, `src/server.mjs`, `src/db.mjs`, new number-assignment tooling, voice tests, `docs/phone-setup.md`.
- [ ] Validate the configured model and voice against the live account. Build explicit number-to-company assignments and production readiness states. Do not treat an assignment as a verified connection.
- [ ] Configure only dedicated project resources after authorization. Bind the real assistant-request/tool/report flow and project secret. Persist call state and final summaries; detect missing final reports and stale calls.
- [ ] Add maximum call duration, concurrency handling, provider-error behavior, and a tested fallback to the company's agreed previous handling. The fallback must work when this application is unreachable.
- [ ] Result: a real inbound call reaches the right approved profile, records a summary, and creates a provisional callback only when requested.
- [ ] Unit gate: wrong/unassigned numbers, unknown tools, retries, missing reports, prompt injection, outdated profiles, and overlapping callbacks are covered.
- [ ] Live gate: with explicit call authorization, test German names/numbers, interruptions, silence, noise, unknown answers, urgent issues, declined callbacks, full calendars, and provider failures. Check every persisted result.
- [ ] Performance gate: proposed p95 caller-turn-to-first-audio below 2.5 seconds over 20 representative turns. Record call setup separately. Prove two simultaneous tenant calls remain isolated; determine the overflow behavior against actual account capacity.
- [ ] Owner review gate: approve disclosure, spoken callback wording, error handling, and fallback before merging interaction changes.

### P5. Deliver real WhatsApp summaries and owner commands

- [ ] Dependencies: P1/P2/P3; own-brand sender, Meta admin and verification access, Twilio account eligibility/credit, HTTPS callbacks, approved templates, and explicit registration/message authorization. Exercise with P4 for final acceptance.
- [ ] Files: `src/domain.mjs`, `src/db.mjs`, `src/webhooks.mjs`, `src/server.mjs`, new delivery worker/adapter, `public/app.js`, WhatsApp tests, `docs/whatsapp-setup.md`.
- [ ] Implement durable outbox processing with leases, bounded retries, permanent failures, provider message IDs, and operator reconciliation after ambiguous send timeouts. A crash after provider acceptance must not trigger blind duplicate resends.
- [ ] Model sender, recipient, opt-in/revocation, last inbound time, template eligibility, and queued/sent/delivered/failed states. Distinguish provider acceptance from delivery. Reconcile callbacks that arrive before the send result is saved.
- [ ] Route summaries only to the verified owner. Prefer minimal notification text and an authenticated dashboard link for sensitive details. Make missing-owner/consent/template failures visible without dropping the saved summary.
- [ ] Complete real owner linking, draft edits, explicit version approval, callback commands, confirmations, unknown-sender rejection, and consent revocation. Test voice notes only if included and funded.
- [ ] Result: one Werkannahme WhatsApp sender supports both owners with isolated commands and reliable delivery evidence.
- [ ] Unit gate: closed windows, approved-template selection, opt-out, duplicates, restart recovery, delayed/reordered callbacks, rate limits, and ambiguous provider responses pass fixture tests.
- [ ] Live gate: with authorization, link two controlled owners. Receive an actual call summary, change and approve a profile by WhatsApp, confirm/cancel a callback, reject the other owner's identifiers, and verify a real approved template outside the service window.
- [ ] Performance gate: proposed summary-to-provider-acceptance below 60 seconds when available, with alerts for older eligible jobs. Report actual delivery time separately; never assert a delivery guarantee from API acceptance.
- [ ] Owner review gate: approve notification content, command responses, failure visibility, and consent screens before merging interaction changes.

### P6. Bound data collection and document the pilot

- [ ] Dependencies: P2 and settled P4/P5 data flows; business/legal identity and privacy review.
- [ ] Files: new export/retention tooling, `src/db.mjs`, `src/assistant.mjs`, data tests, `docs/data-handling.md`, pilot agreement and privacy drafts.
- [ ] Inventory caller/owner data, recordings, transcripts, summaries, logs, backups, and provider artifacts. Choose retention periods and required agreements with the responsible reviewer.
- [ ] Disable unnecessary recording at the provider configuration, not just in the UI. Confirm what transcription and provider logs retain. Obtain required notices/permissions before processing real callers.
- [ ] Implement tenant-scoped export, retention/deletion, provider cleanup retries, and access audit. Define backup expiration and how restored backups respect prior deletions. Execute destructive production cleanup only under an agreed authorization.
- [ ] Result: owners know what is stored, who receives it, how long it remains, and how to obtain support or stop the pilot.
- [ ] Unit gate: cleanup/export never crosses tenants; provider cleanup failures remain visible; retained operational records do not recreate deleted personal data.
- [ ] Live gate: inspect actual provider settings and permitted synthetic artifacts; exercise export and deletion with synthetic tenants. Legal sign-off remains a human requirement, not a test result.
- [ ] Performance gate: retention/export work must preserve the P1 endpoint bound under the same load. Record provider cleanup lag without implying that call deletion removes all provider logs.

### P7. Prove prospect readiness before recruiting

- [ ] Dependencies: P1 through P6; dedicated fictional demo company/number, permitted test recipients, funding, operator review, and explicit deployment/call/message authorizations.
- [ ] Files: repeatable acceptance script, `docs/production-evidence.md`, `docs/demo-guide.md`, incident and rollback runbooks. Generate a project browser driver during implementation; none exists today.
- [ ] Result: a prospect can experience the full real call -> saved summary -> WhatsApp -> owner action workflow. Use fictional data and a dedicated demo owner. Do not expose one prospect's calls to another.
- [ ] Unit gate: all application checks pass at the exact deployed commit. Secrets and runtime data remain outside Git.
- [ ] Live gate: run the P4/P5 scenarios through real telephone and WhatsApp channels. Validate two synthetic tenants and an application restart during pending work. Exercise unavailable host, exhausted provider credit, and failed delivery with the agreed fallback.
- [ ] Live gate: complete an attended day of operation with controlled calls and an overnight observation period. Record alerts, call IDs privately, delivery results, unresolved failures, restore evidence, and the deployed commit. Duration is a proposed pilot gate, not evidence of an uptime SLA.
- [ ] Performance gate: attach the measured P1/P4/P5 results and call/notification cost breakdown. Do not recruit on the basis of simulator output or unverified aggregate cost claims.
- [ ] Release gate: inspect the real mobile dashboard and WhatsApp experience; resolve every blocking correctness or data-isolation defect. Confirm the operator can stop routing and recover service.

### P8. Activate each partner separately

- [ ] Dependencies: P7 and a willing company. Repeat this list independently for company 1 and company 2.
- [ ] Files: private partner onboarding record outside Git; reusable `docs/partner-onboarding.md` and acceptance checklist.
- [ ] Collect the company identity, business number/provider, forwarding capabilities, owner number, expected volume/overlap, opening hours, services, escalation rules, and approved callback policy.
- [ ] Complete agreement, notices, verified invitation, approved profile, opt-in, WhatsApp link, cost limits, and support contact. Record consent without publishing personal data.
- [ ] Demonstrate the prospect's approved profile through a private, bounded real telephone trial before requesting paid activation. Record trial start, expiry, usage allowance, and acceptance.
- [ ] Issue the agreed monthly invoice and record payment and paid-through date. Activate through the operator dashboard only after the agreed payment condition. Document non-payment suspension and reactivation.
- [ ] Provision or assign a separate authorized AI destination. Save the original carrier settings and obtain exact forwarding-change permission. Never borrow the reference number.
- [ ] Live gate: call the actual business number. Prove normal pickup still works before forwarding, then prove unanswered forwarding, caller-number handling, correct company voice, saved summary, WhatsApp delivery, and callback confirmation. Test busy/unreachable rules only if requested.
- [ ] Live gate: remove forwarding and prove previous phone handling is restored. Re-enable only under the agreed activation permission.
- [ ] Performance gate: repeat overlap/latency checks against the partner's actual carrier and agreed volume. Start with limited hours and daily operator checks, then expand only after acceptance.
- [ ] Release gate: the owner signs off on the real workflow and knows how to stop it. A direct call to the AI destination is insufficient evidence of their business-number forwarding.

## Start now and reserve external actions

Start with P1/P2/P3 and the fixture-backed P4/P5 implementation. These require no new AI credit, domain purchase, or number changes. In parallel, prepare the hosting quote, project-specific resource inventory, WhatsApp sender documents/templates, and capped test budget. Do not postpone WhatsApp preparation until the end.

Before external execution, obtain the exact scope: hosting provider/service and deployment, number purchase/assignment and any carrier changes, WhatsApp brand/number registration, and test recipients/calls/messages. The project instructions require explicit authorization for each such action. Funding approval is separate from knowing an API key. Real partner forwarding cannot be completed before the companies and their carriers are known.

## Sources and unresolved evidence

Provider rules were checked against these primary sources on 7 December 2026. Recheck at execution; no account-specific production approval or available balance is inferred.

- [Vapi Twilio import](https://docs.vapi.ai/phone-numbers/import-twilio) documents number and credential prerequisites. [Vapi web calls](https://docs.vapi.ai/quickstart/web) provides a browser test surface, which does not replace telephone acceptance.
- [Twilio German number requirements](https://www.twilio.com/en-us/guidelines/de/regulatory) requires supporting business/address evidence for local numbers. Confirm the selected number type and geographic eligibility before purchase.
- [Twilio Self Sign-Up guide](https://help.twilio.com/articles/6686317584155-What-is-WhatsApp-Self-Sign-Up-) distinguishes own-company onboarding from client onboarding. Confirm our own-brand owner-assistance use case before choosing the registration path.
- [Twilio Tech Provider integration](https://www.twilio.com/docs/whatsapp/isv/tech-provider-program/integration-guide) describes the additional path for client senders. It is not assumed necessary for the proposed single Werkannahme owner channel.
- [Twilio sandbox](https://www.twilio.com/docs/whatsapp/sandbox) has joined-recipient, template, session-expiration, and throughput restrictions. It is useful for authorized integration tests, not the launch solution.
- [Twilio content templates](https://www.twilio.com/docs/content/content-api-resources) and [WhatsApp quickstart](https://www.twilio.com/docs/whatsapp/quickstart) document approval and the 24-hour service window. A phone call does not itself open the owner's WhatsApp window.
- [SQLite online backup](https://sqlite.org/backup.html) describes consistent backup methods. Merely copying an active database file is not the restore plan.

Unproven today: current provider credit, eligible production sender/number, live model/voice compatibility, hosting topology, real forwarding, German voice quality, real WhatsApp delivery, restore timing, measured operating costs, legal acceptance, and partner demand. No launch date is promised until these gates have evidence.
