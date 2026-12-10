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
  if (!authorization.startsWith("Bearer ")) return null;
  const token = authorization.slice("Bearer ".length);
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

  let business = await db
    .prepare(
      `SELECT b.id,b.name,b.owner_phone,b.phone_verified,a.role
       FROM businesses b JOIN business_access a ON a.tenant_id=b.id
       WHERE b.clerk_user_id=? AND a.role='owner'`,
    )
    .get(claims.sub);
  if (!business) {
    const clerkUser = await clerkClient.users.getUser(claims.sub);
    const email = clerkUser.emailAddresses.find(
      (entry) =>
        entry.id === clerkUser.primaryEmailAddressId &&
        entry.verification?.status === "verified",
    )?.emailAddress;
    if (!email) return null;
    const normalizedEmail = email.trim().toLowerCase();
    if (adminEmail && normalizedEmail === adminEmail) {
      const operator = await db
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
    const pending = await db
      .prepare(
        `SELECT b.id,b.name,b.owner_phone,b.phone_verified,a.role
         FROM businesses b JOIN business_access a ON a.tenant_id=b.id
         WHERE b.owner_email=? AND b.clerk_user_id IS NULL AND a.role='owner'`,
      )
      .get(normalizedEmail);
    if (!pending) return null;
    await db
      .prepare(
        "UPDATE businesses SET clerk_user_id=? WHERE id=? AND clerk_user_id IS NULL",
      )
      .run(claims.sub, pending.id);
    business = await db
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
