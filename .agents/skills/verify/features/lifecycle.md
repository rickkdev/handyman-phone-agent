# Business lifecycle

## Sub-features

Private creation, owner verification, approved-knowledge prerequisite, local number mapping, manual activation and suspension, usage visibility, and carrier setup records. Contracts and payment are managed outside the application. There are no trials or monthly call quotas.

## How to get to it (user POV)

Sign in as the operator. Create a business, document owner identity verification, open its knowledge area, save and approve the facts, return to the business list, and enter the assigned provider number. Activate or pause the business with a recorded note. Open Rufumleitung to record previous settings and the agreed rollback instructions.

## Driving it with Playwright

The driver checks owner verification during creation, opens `[data-open-business]`, saves the profile, submits `[data-number-form]`, and uses `[data-lifecycle]` with `#lifecycle-form`. It saves `#forwarding-record-form` without claiming a real carrier test and confirms that acceptance and rollback timestamps remain empty. It finally suspends the business and verifies saved status. It checks the dashboard at 390 pixels and captures desktop and mobile images.

## Gotchas

A local provider-number mapping does not configure or purchase a number. The driver cannot prove provider routing or carrier forwarding. It uses a fictional provider ID. Activation in a disabled local instance does not enable external traffic. Real customer forwarding requires the original carrier settings, permission, and actual normal-answer, unanswered, and rollback calls.
