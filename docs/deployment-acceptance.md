# Hosted product acceptance

Observed on 10 December 2026 at https://www.buerohelfer.ai.

## Verified

- Vercel serves the complete existing application and public landing page. Public health and PostgreSQL readiness return 200. The application deployment is in Frankfurt.
- The existing Clerk development login form loads. Server-issued one-time tickets for the existing linked owner and operator opened their correct live dashboards. No replacement accounts were created.
- The owner sees the existing business, approved knowledge and imported call records. The operator sees the existing business and can open its knowledge and settings.
- Owner access to the operator API returns 403. The operator page rejects the owner. Injecting another tenant identifier does not expose that tenant's records. Isolated PostgreSQL fixtures separately exercise two-owner tenant boundaries.
- A knowledge-draft note and calendar timezone change saved through the public UI survived a Vercel redeployment. The original values were restored through the UI and the identical facts reapproved. A direct comparison confirms both stored draft and approved knowledge match the pre-cutover snapshot exactly.
- The original SQLite database was preserved. An encrypted consistent backup was restored and every original table compared. Six records appended during preparation were imported with a guarded refresh. The complete fresh source snapshot then passed row-hash and relationship verification against Supabase.
- The existing five Clerk users were imported into a production instance. Each imported user retains its previous user ID as an external ID. The linked business and verified operator-email mapping pass the migration preflight. Production keys have not been activated because domain checks remain pending.
- A live encrypted PostgreSQL snapshot was uploaded to a private Storage bucket, downloaded and restored into a separate empty PostgreSQL database. All 32 application/runtime tables passed hash and foreign-key verification.
- One Supabase Cron job runs each minute. Observed successful invocations completed maintenance through the public Vercel endpoint. The job uses a Vault-held authentication secret and a database lease. Hourly backup and seven-day retention are configured. Provider failures cannot stop the remaining maintenance phases.
- `npm run verify` with an isolated PostgreSQL cluster passed 171 checks with no skips. The PostgreSQL browser driver passed all 14 journeys. Its planted failure control exited nonzero with `200 !== 418` and cleaned up its own fixtures.
- Hosting remains on Vercel Hobby and Supabase Free for the owner's stated non-commercial friends trial. No paid plans, Vapi credit purchases, telephone calls, messages, number changes or production-assistant changes were enabled by this deployment.

## Not verified or blocked

- Production Clerk authentication and email-code delivery need the five CNAME records returned by Clerk. Public DNS and Clerk domain checks were still pending at the last check. The original development instance remains active so existing access is preserved. The owner approved email-code sign-in for the production migration.
- A real Vapi browser conversation and contextual follow-up did not run. Vapi rejected a live browser-session request for exhausted account credit. The owner explicitly chose to leave this test blocked. The collaborative browser also denied microphone access. A future live test needs an audio-enabled browser and funded existing Vapi account.
- Existing-user dashboard checks used Clerk's legitimate one-time ticket flow. They do not prove manual password entry, production email delivery or an end-user email-code journey.
- No second owner account exists in the deployed installation. Two-owner isolation was verified in isolated PostgreSQL fixtures. The live owner was denied operator access and could not select another tenant.
- Supabase Storage backups share the same project/provider as the database. They protect against database loss but not deleting the entire project or losing the account. The original encrypted SQLite recovery artifacts remain separately local.

## Evidence and rollback

Private reports, screenshots, encrypted archives and the decision trail remain outside Git under `.audit/vercel-supabase/` and the collaborative browser's artifact directory. They contain private installation data and must not be published. Vercel deployment metadata records the exact deployed Git revision. The final task report names that revision and evidence paths.

The previous landing-only deployment remains available for rollback. PostgreSQL data survives a Vercel rollback, but the old landing-only site does not provide product access. Returning to the original SQLite service after new public writes requires reconciling those writes first. Keep both data stores and recovery keys until public acceptance completes.

Foundational Thinking led to one durable owner for business and security state. Prove It Works led to real PostgreSQL, restoration and deployed browser checks. Sequence Work into Verifiable Units led to checks after import, runtime adaptation, concurrency fixes and public redeployment.
