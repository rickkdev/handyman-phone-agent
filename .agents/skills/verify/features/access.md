# Private access

## Sub-features

Private enrollment, operator login, single-use owner invitation, separate browser sessions, and forbidden cross-business operator access.

## How to get to it (user POV)

Open the application and sign in with the operator's configured number and password. Create a business in the operator dashboard. Give its private invitation only to the independently verified owner. The owner opens the link and creates a password.

## Driving it with Playwright

The driver fills `#auth-form`, creates two businesses through `#create-business-form`, and accepts each invitation through `#invite-form` in a separate context. It checks that the invitation token leaves the address and the owner has no operator creation or return controls. Read-only requests confirm distinct business IDs and a 403 for owner access to another business's operator endpoint.

## Gotchas

The temporary operator comes from bootstrap environment variables. The driver uses fictional phone numbers and never sends verification codes. WhatsApp possession checks and real owner identity require separate evidence. Expired and reused invitation behavior is covered by the application tests.
