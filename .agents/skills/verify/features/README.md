# Werkannahme feature map

The primary user interface is the browser dashboard. Telephone and WhatsApp webhooks are separate provider entry points. The local browser driver covers the dashboard and labelled simulators. Real provider acceptance needs separate authorization and evidence.

- [Private access](access.md) covers operator login, private invitations, owner login, and tenant boundaries.
- [Business lifecycle](lifecycle.md) covers creation, verification, number mapping, activation, suspension, usage visibility, and forwarding records.
- [Business knowledge](knowledge.md) covers drafting, saving, approval, and simulator-only owner changes.
- [Callbacks](callbacks.md) covers saved reception summaries, provisional callback requests, and confirmation.
- [WhatsApp](whatsapp.md) covers recipient setup, demo access, simulator commands, real-channel linking guidance, and delivery visibility.

The complete browser command is `node scripts/verify-ui.mjs`. All 14 expected steps must run. A feature page describes both automated coverage and the provider-dependent gaps.
