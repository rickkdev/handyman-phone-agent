# Connect and operate owner WhatsApp messaging

The delivery code is implemented. No sender registration, message, purchase, or live delivery test was performed during implementation. Keep `ENABLE_WHATSAPP_DELIVERY` unset until the operator authorizes real messages to named recipients.

## Prepare the sender

1. Select an own-brand WhatsApp sender owned by the operator. Do not use the protected reference number.
2. Complete the provider's registration and business checks with the responsible account administrator.
3. Configure the application HTTPS origin and project credentials through the host's secret mechanism.
4. Configure the sender's inbound webhook as `https://YOUR_HOST/webhooks/whatsapp` and its status webhook as `https://YOUR_HOST/webhooks/whatsapp/status`.
5. Set `WHATSAPP_SENDER_NUMBER` to the sender's international telephone number without a `whatsapp:` prefix.
6. Set `ENABLE_WHATSAPP_WEBHOOK=1` after the sender and webhook change are authorized. This accepts signed incoming events; it does not enable outbound delivery.
7. Submit the proposed utility template for approval. Its notification should tell the owner that a call note is available in the protected dashboard. Variable `1` is the dashboard URL. Do not include caller names, phone numbers, reasons, or summaries in the template.
8. After checking that the exact template is approved, set `WHATSAPP_SUMMARY_TEMPLATE_SID` to its Content SID and `WHATSAPP_SUMMARY_TEMPLATE_APPROVED=1`. Revoke this setting if the provider pauses or rejects the template.

Twilio requires an eligible sender, WhatsApp account, and the appropriate business setup. Approved templates support notifications outside the 24-hour service window. A phone call does not open that window. [Sender registration](https://www.twilio.com/docs/whatsapp/self-sign-up), [template notification setup](https://www.twilio.com/docs/whatsapp/tutorial/send-whatsapp-notification-messages-templates).

## Link each owner

1. Verify the business owner's identity through the assisted onboarding procedure.
2. In that owner's authenticated dashboard, open WhatsApp and save the desired WhatsApp recipient number with its international prefix. The default is the account phone. Changing it leaves the account and business phone unchanged, invalidates old link codes and consent, unlinks the old sender, and suppresses unsent jobs. A number already assigned to another account is rejected. Wait for any in-flight send to finish before changing the number.
3. Generate a one-use WhatsApp link code. From the saved recipient number, send `Verbinden CODE` to the configured sender. The dashboard shows the command, expiry, sender, and remaining connection requirements.
4. Send `Benachrichtigungen erlauben` to allow new call notifications. Linking alone does not grant notification consent.
5. Send `Benachrichtigungen` to inspect consent status. Send `STOP` to stop notifications. `START` permits new notifications again.
6. Exercise `Profil`, a profile edit, the explicit version approval command, callback inspection, and a callback action. Verify the same saved state in the dashboard.

Every authenticated incoming owner message opens or refreshes that owner's 24-hour service window. Direct command replies can be sent inside this window even when call notifications are disabled. This permits linking, consent, and STOP confirmations. Notifications require explicit opt-in and a matching verified owner link.

STOP suppresses queued call notifications. Re-enabling notifications does not release those old notifications. A message already accepted by the provider cannot be recalled by this application.

## Enable authorized delivery

1. Confirm the recipient's opt-in and the authorization for real test messages.
2. Set `ENABLE_WHATSAPP_DELIVERY=1` and restart the service under the agreed deployment procedure.
3. Make an authorized call to the business's dedicated destination. Verify the saved call note, the outgoing job, and its provider status.
4. Close the recipient's service window through normal passage of time, then perform an authorized template notification test. Do not claim that a send inside the open window proves this case.
5. Repeat with the second controlled business and owner. Attempt a callback action with the other tenant's identifier and verify that it fails.

The worker sends a short notice and an authenticated dashboard link. The call summary remains in the dashboard. Simulation calls are never sent through the real notification channel. Long owner replies are stored as numbered child jobs below Twilio's 1,600-character Body limit. Their failures remain visible separately. [Messages API](https://www.twilio.com/docs/messaging/api/message-resource).

## Interpret delivery state

`blocked` means a prerequisite is missing. The detail identifies configuration, verification, consent, lifecycle, service window, or template problems. `sending` means the worker holds a lease. `provider_accepted` means Twilio returned a usable message identifier, not that WhatsApp delivered the message. Signed callbacks advance the state to `queued`, `sending`, `sent`, `delivered`, `read`, `failed`, or `undelivered`. Delivery and read evidence cannot be replaced by an older callback. [Provider statuses](https://www.twilio.com/docs/messaging/guides/outbound-message-status-in-status-callbacks).

`retry` means the provider explicitly rejected a request with HTTP 429. The worker retries with backoff and stops after five attempts. Other definite HTTP client rejections become `failed` with a safe numeric error code. Provider error text and credentials are not copied into job details.

`uncertain` means a timeout, connection failure, HTTP server error, malformed acceptance response, or expired in-flight lease left acceptance unknown. The worker does not resend these jobs automatically. A blind retry could send the same message twice.

1. Inspect the provider's message log for the recipient and time of the uncertain send.
2. If the matching provider message exists and its signed status reached this application, associate that message identifier through the operator reconciliation action. Check the content and time before association. Recipient matching alone does not prove which call the message concerned.
3. If the evidence remains inconclusive, close the uncertain job without resending. Its state becomes `abandoned`, and the ordinary retry action cannot restart it.
4. Use the operator retry action only for a definitively rejected `failed` job or a `blocked` job after its prerequisite is repaired. It rechecks consent, tenant, and service-window requirements. It cannot retry an accepted, delivered, uncertain, suppressed, or abandoned message.

Signed status events arriving before the API response are stored and reconciled when the message identifier is saved. An unmatched signed receipt is not evidence that a particular local job was delivered.

## Verify without sending messages

Run `node --test tests/delivery.test.mjs`. The suite uses a real in-memory SQLite database and an injected provider boundary. It checks disabled delivery, two-owner isolation, consent and STOP, templates, retries, status ordering, crash recovery, uncertain-send reconciliation, long replies, and overlapping worker passes. It makes no provider request. Real sender approval, template eligibility, recipient consent, costs, and delivery remain separate live acceptance requirements.
