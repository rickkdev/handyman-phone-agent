# Verification evidence

Updated 7 December 2026. This records the code-first implementation after the operator removed trials, billing features, and monthly call quotas.

## Current local results

- `npm run verify` passes 91 tests, with no failures or skipped tests.
- `npm run verify:ui` passes all 13 expected browser steps against an isolated running application.
- `npm run verify:ui:failure-control` exits 1 with the expected doctor mismatch `200 !== 418`. Its result records failure and successful cleanup.
- The browser result records no unexpected external browser requests. All provider flags are disabled for the browser run.
- The encrypted backup and clean-destination restore functions preserve live WAL records and two isolated synthetic tenant values. Wrong-key, tampering, overwrite, and existing-sidecar cases reject safely.
- Backup and restore CLI scripts were exercised against a synthetic two-tenant database.
- A signed S3 upload adapter is tested with an injected provider fixture and a separately calculated signature. No actual bucket upload occurred.
- Schema migration preserves an existing account and approved facts. A failed migration rolls back schema additions, and unknown newer schemas are rejected.

The 13 browser steps are doctor, private login, two businesses, approved facts, number mapping, activation, forwarding record, owner invitation, tenant isolation, saved callback, WhatsApp draft approval, suspension, and mobile layout. The forwarding record remains unverified; the driver does not pretend to change a carrier.

## Independent review

An independent reviewer reproduced three defects in the implementation:

1. Old blocked WhatsApp jobs could starve another tenant's eligible delivery.
2. The monitoring endpoint returned healthy status despite failed or stale backups.
3. Operator text extraction and voice upload were absent from the scoped route allowlist.

The defects were fixed. Queue fairness, monitoring health, and operator setup have regression checks. The reviewer reran the delivery-starvation reproduction successfully and found no further actionable issue in that reviewed scope. A separate comment review found no eligible comments or suppressions.

Cross-family audit-trail review was unavailable because the alternative provider was unauthenticated. The available independent reviewer used the same model family. This limitation is not live production evidence.

## Reusable commands and evidence

The verification skill is `.agents/skills/verify/SKILL.md`. Its feature map covers access, operator lifecycle, approved business knowledge, callbacks, and WhatsApp owner management.

Local artifacts remain outside Git:

- `.audit/final-code-verify.txt`
- `.audit/ui-verification/result.json`
- `.audit/ui-verification/operator.png`
- `.audit/ui-verification/operator-mobile.png`
- `.audit/ui-verification/owner-whatsapp-simulator.png`
- `.audit/ui-failure-control/result.json`

Temporary application data is deleted after browser verification, while evidence survives. No actual phone call, WhatsApp message, resource purchase, provider configuration, or deployment occurred in this implementation phase.

## Outstanding live acceptance

There is no production URL. Docker is unavailable locally, so the container artifact has not been built. Actual host restart behavior, proxy addresses, off-host backup upload/download/restore, external monitoring alerts, German telephone conversations, real WhatsApp delivery and commands, outside-window templates, and provider-independent fallback remain unverified.

Real customer facts, contracts, consent, destination eligibility, and business-number forwarding are later customer-specific work. The [production checklist](production-checklist.md) lists the separate recruitment and activation gates.

Historical provider observations remain in [integrations](integrations.md). A previously observed Vapi 402 does not establish current credit status, and a successful account GET does not prove a usable call.
