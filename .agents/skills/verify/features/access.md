# Private access

## Sub-features

Invite-only Clerk customer login, operator login, owner-to-business email mapping, separate browser sessions, and forbidden cross-business operator access.

## How to get to it (user POV)

Open the application and sign in with the operator's configured email address and password. Create a business with the owner's email in the operator dashboard. Choose **Inhaber einladen** to send the Clerk invitation. The owner opens the email, verifies the invited address, and sets a password.

## Driving it with Playwright

The driver removes Clerk credentials, uses the local one-time invitation fixture, and creates two businesses through `#create-business-form` with fictional email addresses. It accepts each invitation in a separate context, signs one owner out, and signs that owner back in with the invited email and password. It checks that the invitation token leaves the address and the owner has no operator creation or return controls. Read-only requests confirm distinct business IDs and a 403 for owner access to another business's operator endpoint.

## Gotchas

The temporary operator comes from bootstrap environment variables. The driver uses fictional phone numbers and email addresses and never sends invitation emails or verification codes. WhatsApp possession checks and real owner identity require separate evidence. Expired and reused local invitation behavior is covered by the application tests.

The website redirects signed-out visitors to `/login`. The browser driver adds and removes an email through **Website-Zugang** at `/Admin`. Server tests cover verified Clerk visitor access, revocation of existing sessions, operator-only management, CSRF, and denial of business data to visitors. Static export is disabled because it cannot enforce login.
