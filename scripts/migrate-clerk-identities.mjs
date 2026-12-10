import { readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { openPostgres, postgresTransaction } from "../src/postgres.mjs";

const usersPath = process.argv[2];
if (!usersPath)
  throw new Error(
    "Usage: node scripts/migrate-clerk-identities.mjs <production-users.json> [--apply]",
  );
const exported = JSON.parse(await readFile(usersPath, "utf8"));
const users = Array.isArray(exported) ? exported : exported.data;
if (!Array.isArray(users)) throw new Error("Expected a Clerk user export.");
function verifiedEmail(user) {
  return user.email_addresses
    ?.find(
      (email) =>
        email.id === user.primary_email_address_id &&
        email.verification?.status === "verified",
    )
    ?.email_address?.trim()
    .toLowerCase();
}
const db = await openPostgres(process.env.DATABASE_URL);
try {
  const result = await postgresTransaction(db, async () => {
    const businesses = await db
      .prepare(
        "SELECT id,clerk_user_id,owner_email FROM businesses WHERE clerk_user_id IS NOT NULL",
      )
      .all();
    const operator = await db
      .prepare("SELECT tenant_id FROM business_access WHERE role='operator'")
      .get();
    if (!operator) throw new Error("Existing operator is missing.");
    if (
      !users.some(
        (user) =>
          verifiedEmail(user) === process.env.ADMIN_EMAIL?.trim().toLowerCase(),
      )
    )
      throw new Error(
        "Existing verified operator email was not preserved in production.",
      );
    const mappings = businesses.map((business) => {
      const candidates = users.filter(
        (user) =>
          user.external_id === business.clerk_user_id ||
          user.id === business.clerk_user_id,
      );
      if (
        candidates.length !== 1 ||
        verifiedEmail(candidates[0]) !==
          business.owner_email?.trim().toLowerCase()
      )
        throw new Error(
          "Existing business identity has no unique verified production mapping.",
        );
      return {
        businessId: business.id,
        previousId: business.clerk_user_id,
        productionId: candidates[0].id,
      };
    });
    if (process.argv.includes("--apply")) {
      for (const mapping of mappings.filter(
        (mapping) => mapping.previousId !== mapping.productionId,
      )) {
        const changed = await db
          .prepare(
            "UPDATE businesses SET clerk_user_id=? WHERE id=? AND clerk_user_id=?",
          )
          .run(mapping.productionId, mapping.businessId, mapping.previousId);
        if (changed.changes !== 1)
          throw new Error("Identity mapping changed during migration.");
        await db
          .prepare("INSERT INTO operator_audit VALUES(?,?,?,?,?,?)")
          .run(
            randomUUID(),
            operator.tenant_id,
            mapping.businessId,
            "clerk_production_identity",
            JSON.stringify(mapping),
            new Date().toISOString(),
          );
      }
    }
    return {
      verified: true,
      applied: process.argv.includes("--apply"),
      linkedBusinesses: mappings.length,
      operatorPreserved: true,
      mappings,
    };
  });
  if (process.env.IDENTITY_MIGRATION_REPORT)
    await writeFile(
      process.env.IDENTITY_MIGRATION_REPORT,
      JSON.stringify(result, null, 2),
      { mode: 0o600 },
    );
  console.log(
    JSON.stringify({
      verified: result.verified,
      applied: result.applied,
      linkedBusinesses: result.linkedBusinesses,
      operatorPreserved: result.operatorPreserved,
    }),
  );
} finally {
  await db.close();
}
