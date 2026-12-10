import { websiteApproved } from "./website-access.mjs";
import { verifyToken } from "@clerk/backend";

export async function clerkSessionFor(
  request,
  db,
  clerkClient,
  secretKey,
  authorizedParties,
  adminEmail,
) {
  const authorization = request.headers.authorization || "";
  const token = authorization.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length)
    : (request.headers.cookie || "").split(";").map(value => value.trim())
      .find(value => value.startsWith("__session="))?.slice("__session=".length);
  if (!token) return null;
  let claims;
  try {
    claims = await verifyToken(token, {
      secretKey,
      authorizedParties,
    });
  } catch {
    return null;
  }
  if (typeof claims.sub !== "string") return null;

  const clerkUser = await clerkClient.users.getUser(claims.sub);
  const email = clerkUser.emailAddresses.find(entry =>
    entry.id === clerkUser.primaryEmailAddressId && entry.verification?.status === "verified",
  )?.emailAddress;
  if (!email) return null;
  const normalizedEmail = email.trim().toLowerCase();
  if (adminEmail && normalizedEmail === adminEmail) {
    const operator = db
      .prepare(
        `SELECT b.id,b.name,b.owner_phone,b.phone_verified,a.role
         FROM businesses b JOIN business_access a ON a.tenant_id=b.id
         WHERE a.role='operator' LIMIT 1`,
      )
      .get();
    if (!operator) return null;
    return {
      tenantId: operator.id,
      authMethod: "clerk",
      user: {
        id: operator.id,
        businessName: operator.name,
        phone: operator.owner_phone,
        phoneVerified: Boolean(operator.phone_verified),
        role: "operator",
      },
    };
  }
  if (!websiteApproved(db, normalizedEmail)) return null;
  let business = db.prepare(
    `SELECT b.id,b.name,b.owner_phone,b.phone_verified,a.role
     FROM businesses b JOIN business_access a ON a.tenant_id=b.id
     WHERE b.clerk_user_id=? AND b.owner_email=? AND a.role='owner'`,
  ).get(claims.sub, normalizedEmail);
  if (!business) {
    const pending = db
      .prepare(
        `SELECT b.id,b.name,b.owner_phone,b.phone_verified,a.role
         FROM businesses b JOIN business_access a ON a.tenant_id=b.id
         WHERE b.owner_email=? AND b.clerk_user_id IS NULL AND a.role='owner'`,
      )
      .get(normalizedEmail);
    if (!pending) return {
      authMethod: "clerk",
      user: { id: claims.sub, email: normalizedEmail, role: "visitor" },
    };
    db.prepare(
      "UPDATE businesses SET clerk_user_id=? WHERE id=? AND clerk_user_id IS NULL",
    ).run(claims.sub, pending.id);
    business = db
      .prepare(
        `SELECT b.id,b.name,b.owner_phone,b.phone_verified,a.role
         FROM businesses b JOIN business_access a ON a.tenant_id=b.id
         WHERE b.clerk_user_id=? AND a.role='owner'`,
      )
      .get(claims.sub);
  }
  if (!business) return null;
  return {
    tenantId: business.id,
    authMethod: "clerk",
    user: {
      id: business.id,
      businessName: business.name,
      phone: business.owner_phone,
      phoneVerified: Boolean(business.phone_verified),
      role: business.role,
    },
  };
}
