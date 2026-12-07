# Business knowledge

## Sub-features

Assisted fact entry, explicit saved-version approval, owner draft edits, and separate approved knowledge for each business.

## How to get to it (user POV)

Open Betriebswissen from the business dashboard. Enter the business facts, save the draft, review the saved version, check the approval box, and approve. Owner commands also create drafts that need explicit approval.

## Driving it with Playwright

The driver uses `#example-profile` for fictional initial facts, edits `#profile-form`, saves it, checks `#approve-check`, and clicks `#approve-profile`. Read-only state checks confirm the approved name. A later WhatsApp simulator edit changes the draft and preserves the earlier approved services until `Freigeben VERSION` is sent.

## Gotchas

The driver uses no AI extraction or microphone provider. These have explicit transfer-consent paths and separate fixture tests. No part of the driver establishes spoken answer accuracy. The second business intentionally remains unapproved to prove isolation.
