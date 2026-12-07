# WhatsApp

## Sub-features

Owner command simulation, draft editing and approval, official sender linking instructions, opt-in and STOP guidance, and saved delivery failures.

## How to get to it (user POV)

Open WhatsApp in the business dashboard. The web input is explicitly a simulator. For the real channel, use a linking code only with the official sender confirmed by the operator. Send `Benachrichtigungen erlauben` to allow summaries and `STOP` to revoke delivery. Inspect saved statuses without treating provider acceptance as delivery.

## Driving it with Playwright

The driver sends a profile edit and `Freigeben VERSION` through `#whatsapp-form`, then verifies the draft and approved states and the other owner's unchanged records. It captures the actual simulator screen. Operator cards show blocked, failed, uncertain, and retrying jobs; an uncertain job has no blind resend button.

## Gotchas

All delivery is disabled in this driver. It does not prove real opt-in, approved templates, delivery receipts, closed-window sends, retries, or phone-to-WhatsApp summaries. Those paths have provider-fixture tests and still need explicitly authorized controlled real messaging through an approved production sender.
