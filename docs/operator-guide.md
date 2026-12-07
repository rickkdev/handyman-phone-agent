# Demonstrate and operate the first two businesses

## Prepare local verification

1. Use Node 24 or later and run `npm ci`.
2. Run `npm run verify`.
3. Run `npm run verify:ui`. The driver starts its own isolated application and browser, exercises two fictional businesses, and cleans up temporary data.
4. Open the screenshots and result in `.audit/ui-verification/`. Telephone and WhatsApp steps in this run are explicitly simulated.
5. For a manually operated local instance, set development configuration with a private data directory plus your operator telephone login and a strong operator password. Run `node --env-file=.env scripts/start.mjs`. Keep `.env` outside Git. First startup creates the operator; later starts use the persisted account.
6. Open the startup URL and sign in. Local development defaults to `http://127.0.0.1:8791`. Production has no published URL yet.

## Set up a business after agreement

1. Handle the contract and payment separately. No application billing setup is needed.
2. Sign in as the operator. Choose **Privaten Betrieb anlegen** and enter the business name and owner number.
3. Confirm **Identit?t des Inhabers unabh?ngig gepr?ft** only after an independent check with the actual owner.
4. Copy the private invitation through the displayed dialog and give it to the verified owner through an agreed channel. It expires after 24 hours and can be used once.
5. Open the business and enter its facts. Review the saved draft with the owner, then approve the displayed version.
6. Assign a dedicated, authorized Vapi destination under **KI-Zielnummer zuordnen**. This changes only the application's mapping.
7. Configure the provider using [phone setup](phone-setup.md) after permission. Call the destination and check the approved facts before relying on it.
8. Let the owner accept their invitation and choose a password. Issuing another invitation revokes previous invitations and owner sessions, so it is also the assisted recovery procedure.
9. Link the owner's WhatsApp using [WhatsApp setup](whatsapp-setup.md). The owner separately opts into notifications.
10. Choose **Aktivieren**. This requires verified owner identity, approved facts, and a number assignment. It does not configure the provider or the customer's carrier.
11. Assist unanswered-call forwarding using the carrier-specific settings. Save the previous settings and test rollback.
12. Record acceptance only after the actual business-number test and owner sign-off.

Repeat these steps independently for each business. Never use one prospect's owner account or number mapping for another.

## Support the owner

- **Betriebswissen** shows drafts and the approved version. A draft never silently changes spoken business facts.
- **Anrufe** shows saved summaries. Missing provider analysis is shown honestly.
- **Kalender** distinguishes a provisional callback request from a confirmed callback. Neither is a confirmed service appointment.
- WhatsApp owners can inspect callbacks, draft business changes, approve a specific version, and confirm or cancel callback actions. The provider channel must actually be connected.
- Export tenant data through authenticated `GET /api/export` or the operator-scoped equivalent. Store the response securely.
- Regenerate an invitation for assisted password recovery after verifying owner identity again. Give the token only to that owner.

## Inspect operation and costs

1. Open the operator overview and inspect call counts, reported minutes, reported USD provider costs, missing reports, and delivery failures.
2. Compare these with Vapi/Twilio billing. The dashboard does not include every carrier leg, messaging fee, hosting fee, tax, or currency conversion.
3. Check storage and backup status. Configure an independent monitor against authenticated `GET /api/monitor` using the secret monitoring token.
4. Resolve failed jobs after correcting consent, template, or provider issues.
5. For an uncertain send, compare provider logs first. The reconciliation endpoint accepts only a matching signed provider receipt, or closes the job as abandoned. Never retry merely because a timeout occurred.
6. Review [recovery procedures](operations.md) after incidents. Configure remote backup expiration and an off-host restore drill before customer operation.

## Suspend service

1. Choose **Pausieren** for the business and record a reason.
2. Confirm new direct AI calls are refused and outstanding final reports remain saveable.
3. Help the owner restore the saved carrier handling. Pausing the application does not remove carrier forwarding.
4. Verify the actual business number returns to the agreed handling.
5. Reactivate only after resolving the incident and confirming the owner's forwarding choice.
