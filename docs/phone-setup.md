# Connect a dedicated business telephone destination

No telephone provider configuration or real call has been performed for this release. These instructions prepare the next authorized setup.

## Configure an authorized destination

1. Confirm the business identity, address eligibility, carrier, and dedicated destination. Exclude every reference-project number and webhook.
2. Configure scoped provider credentials through the production host's secret mechanism.
3. Import only the dedicated Twilio number into Vapi. Follow the [official Twilio import procedure](https://docs.vapi.ai/phone-numbers/import-twilio).
4. Set the number's server URL to `https://<application-host>/webhooks/vapi` and the `x-vapi-secret` header to the independent project webhook secret.
5. Configure the number for dynamic assistant requests. Keep the approved model, German transcription, voice, no-recording settings, and tool/report events. The application returns the tenant's approved assistant at call admission.
6. Enter the matching Vapi phone-number ID and telephone number in the operator dashboard. An entered mapping does not prove provider configuration.
7. Enable `ENABLE_VOICE_WEBHOOK=1` only after real use is authorized. Activate the business after owner verification and profile approval.
8. Authorize a controlled inbound call. Check AI identification, exact approved services/hours, unknown questions, callback consent, provisional wording, saved summary, and actual owner notification.
9. Check provider-reported minutes and costs. Missing reports trigger read-only reconciliation; unresolved reports remain visible.

Vapi's assistant request deadline is short. No provider lookup happens on the admission path. A running call uses an approved profile snapshot; a newer draft cannot change it. End-of-call reports are persisted idempotently. [Server events](https://docs.vapi.ai/server-url/events), [end-of-call reports](https://docs.vapi.ai/server-url/end-of-call-report).

## Set up unanswered-call forwarding

1. Ask the owner for the exact carrier and service type. Obtain permission for the specific change.
2. Save the complete existing forwarding and voicemail configuration. Do not guess universal dial codes or overwrite unconditional forwarding.
3. Confirm ordinary pickup works before forwarding.
4. Follow that carrier's current unanswered-call forwarding procedure to the dedicated destination. Agree the delay. Configure busy or unreachable forwarding only when specifically requested.
5. Call the actual business number. First answer it normally, then let it ring unanswered.
6. Confirm the intended agent answers, caller-number handling is understood, approved facts are correct, and a requested callback and summary reach the correct owner.
7. Restore the original settings and call the business number again. Confirm the previous handling is restored.
8. Re-enable only under the agreed activation permission. Record checks in the dashboard's forwarding form.

## Handle outage and overflow

Agree a fallback that operates when this application is unreachable. Configure provider-independent static error handling or an independent destination and test the actual provider failure path. Never transfer back to the same forwarded business number without a verified loop-prevention design.

Twilio supports a fallback URL when its primary request fails, but a successful HTTP response followed by a failed SIP leg can require a different provider action. Test the chosen route rather than assuming a fallback URL covers every Vapi failure. [Twilio availability and reliability](https://www.twilio.com/docs/usage/security/availability-reliability), [Vapi connection troubleshooting](https://docs.vapi.ai/calls/troubleshoot-call-connection-errors).

The application refuses new calls for inactive businesses and when configured simultaneous-call capacity is full. It bounds individual call duration. These safeguards cannot restore the customer's carrier settings. The owner and operator must retain the saved rollback procedure and support contact.
