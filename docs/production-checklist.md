# Production checklist for the first two customers

Updated 10 December 2026. The public domain is `buerohelfer.ai`, and Vercel is selected for the static landingpage. The customer application still needs an always-on server and persistent storage. No deployment or real customer operation is verified.

## Agreed scope

The operator contacts businesses personally. Customers sign a separate contract and pay outside this application. There are no trials, Stripe integration, invoices, payment gates, monthly call quotas, or automatic overage charges in the application. The operator creates the business, reviews facts with the owner, and activates the agent manually.

Usage and provider-reported costs are monitored. Per-call duration and simultaneous-call limits protect infrastructure. They are operational safeguards, not monthly allowances or a guaranteed spending ceiling. Provider account funding and any automatic recharge remain separate account settings.

The provider is LunikLabs GmbH, Neuer Wall 10, 20354 Hamburg, with support contact info@luniklabs.com. Production account setup and provider agreements still need confirmation. Local implementation is authorized. Deployment, provider changes, purchases, registration, real calls, messages, and production deletion still require specific authorization under AGENTS.md.

## Implemented and locally verified

- [x] Operator dashboard creates separate businesses without manual code or database editing.
- [x] Private, expiring, single-use owner invitations replace public enrollment in the application runtime.
- [x] Invitation renewal revokes previous invitations and owner sessions.
- [x] Operator records independent owner verification. Entering a telephone number does not verify identity.
- [x] Operator enters facts and approves a version after review. Owners edit and approve the same tenant-scoped facts.
- [x] Activation requires owner verification, approved facts, and a dedicated local number assignment. No payment or trial record is required.
- [x] Operator suspends and reactivates a business. Suspension blocks new AI admission and new telephone tools, while final reports remain saveable.
- [x] Number assignment is unique across tenants and does not change a provider. Active calls prevent reassignment.
- [x] Telephone assistant identifies itself as AI, receives approved facts, and uses an approved snapshot for the call.
- [x] Unknown-answer and provisional callback rules remain explicit. Callers cannot invoke owner commands.
- [x] Authenticated call reports save summaries once, track reported duration/cost, and queue owner notifications.
- [x] Missing final reports can be recovered through a read-only Vapi lookup. Unresolved reports remain visible.
- [x] Monthly usage display has no quota. Missing cost/duration reports are marked incomplete.
- [x] WhatsApp delivery has verified tenant routing, explicit notification opt-in, STOP, service-window checks, and approved-template configuration.
- [x] Durable leases, bounded rate-limit retries, delivery callbacks, and early/reordered callback reconciliation are covered by fixtures.
- [x] Uncertain sends require operator reconciliation. Timeouts and crashes cannot trigger blind duplicate resends.
- [x] Blocked jobs for one tenant cannot permanently starve another tenant's eligible delivery.
- [x] Long owner replies split into durable messages within the provider's body limit.
- [x] Simulated call summaries never reach the live delivery worker.
- [x] Production configuration requires persistent storage, HTTPS origin, independent secrets, and explicit proxy trust.
- [x] Production never reads sibling-project credentials. External delivery and voice gates default to disabled.
- [x] Existing SQLite accounts and approved facts survive schema migration. Unknown newer schemas are rejected.
- [x] Encrypted online SQLite backup and non-destructive restore are exercised with synthetic records.
- [x] Wrong-key, tampering, overwrite, and live-WAL recovery cases are covered.
- [x] Scheduled backups, signed S3-compatible upload code, local archive expiration, and failure status are implemented.
- [x] Protected monitoring reports stale calls, delivery failures, storage state, and failed/stale backups.
- [x] Tenant export excludes credentials and session/invitation secrets. Explicit retention removes expired content while preserving recent idempotent work.
- [x] Forwarding setup, previous settings, acceptance, and rollback evidence can be recorded through the operator dashboard.
- [x] A reusable Playwright driver exercises two businesses through the real local UI, including a planted failure control and cleanup.
- [x] An independent correctness review reproduced delivery starvation, backup monitoring, and missing operator-route defects; fixes and regression checks were added.
- [x] A short [operator guide](operator-guide.md), [phone setup guide](phone-setup.md), [WhatsApp setup guide](whatsapp-setup.md), and [operations guide](operations.md) exist.

These checks establish local application behavior. Provider responses in automated call/message checks are fixtures. The browser driver uses the running local application with external channels disabled.

## Recruitment readiness gates still open

- [ ] Select an always-on host and persistent storage, obtain access, authorize deployment, and publish the real HTTPS URL.
- [ ] Exercise the Docker artifact on a machine with Docker. Docker is unavailable in this development environment.
- [ ] Inject production credentials through secure entry. Confirm current Vapi funding and provider model/voice access.
- [ ] Review the prepared legal pages and confirm provider/privacy agreements before processing real callers. See [static landing launch](landing-launch.md).
- [ ] Authorize and configure dedicated telephone resources. Keep all reference resources unchanged.
- [ ] Register an eligible own-brand WhatsApp sender, verify Meta access/business requirements, and obtain template approval.
- [ ] Select two controlled owner recipients and a controlled caller. Obtain their consent and authorize real tests with a spending allowance.
- [ ] Prove real German calls, AI disclosure, unknown answers, interruptions, summaries, requested/declined callbacks, two-tenant isolation, overlap, and provider failures.
- [ ] Prove real WhatsApp linking, opt-in, summaries, owner edits/approval, callback actions, STOP, delivery failures, and a template outside the service window.
- [ ] Configure independent monitoring and demonstrate an actual outage alert.
- [ ] Configure a private off-host backup destination and its remote lifecycle policy. Download an actual uploaded object and restore a clean instance.
- [ ] Confirm retention periods and execute the authorized production cleanup schedule. Apply retention before enabling delivery after a restore.
- [ ] Prove provider-independent telephone fallback. A fallback that calls the original forwarded business number can loop and is unacceptable.
- [ ] Record deployed commit, live evidence, measured call quality/latency, usage costs, and unresolved failures.
- [ ] Observe controlled operation across an attended period and overnight before claiming readiness to recruit.

## Customer-specific activation, repeat twice

1. Record the separate contract agreement outside the application. The operator decides when to activate.
2. Create the private business and verify owner identity independently.
3. Enter services, hours, area, FAQ, callback rules, unknown-answer rules, and escalation instructions. Review with the owner and approve.
4. Assign that customer's dedicated authorized destination and verify provider routing through a direct controlled call.
5. Link the owner's WhatsApp, record opt-in, and demonstrate commands and delivery.
6. Activate through the operator dashboard.
7. Save existing carrier settings. Help configure unanswered-call forwarding only with that owner's permission.
8. Call the actual business number. Check ordinary pickup, unanswered forwarding, caller identity, correct facts, saved summary, WhatsApp delivery, and provisional callback handling.
9. Remove forwarding and prove previous handling returns. Re-enable only under the customer's activation permission.
10. Record owner acceptance, support contact, escalation route, and how to stop forwarding.

A direct call to the AI destination does not prove carrier forwarding. A local mapping, enabled integration flag, or operator-entered acceptance record is not an independently observed live test.

See [verification evidence](verification.md), [current launch decisions](launch-decisions.md), and [architecture](architecture.md).
