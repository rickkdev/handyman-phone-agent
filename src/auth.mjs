import {
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { hash, now, text, phone, emptyProfile, fail } from "./domain.mjs";
import { transaction } from "./db.mjs";

export function passwordHash(password) {
  text(password, "Passwort", 256);
  if (password.length < 12)
    fail(400, "Das Passwort muss mindestens 12 Zeichen enthalten.");
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}
function verifyPassword(password, stored) {
  if (typeof password !== "string" || password.length > 256) return false;
  const [salt, digest] = stored.split(":");
  const actual = scryptSync(password, salt, 64);
  return timingSafeEqual(actual, Buffer.from(digest, "hex"));
}
export async function createSession(db, tenantId) {
  const token = randomBytes(32).toString("hex"),
    csrfToken = randomBytes(24).toString("hex");
  await db
    .prepare("INSERT INTO sessions VALUES(?,?,?,?)")
    .run(hash(token), tenantId, csrfToken, Date.now() + 7 * 86400000);
  return { token, csrfToken };
}
export async function register(db, input) {
  const ownerEmail = input.email
    ? text(input.email, "E-Mail-Adresse", 254).toLowerCase()
    : null;
  if (ownerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail))
    fail(400, "Bitte eine gültige E-Mail-Adresse eingeben.");
  const name = text(input.businessName, "Betriebsname", 180),
    ownerPhone = phone(input.phone),
    digest = passwordHash(input.password);
  return await transaction(db, async () => {
    if (
      await db
        .prepare(
          "SELECT id FROM businesses WHERE owner_phone=? UNION SELECT tenant_id FROM whatsapp_recipients WHERE phone=?",
        )
        .get(ownerPhone, ownerPhone)
    )
      fail(409, "Für diese Nummer besteht bereits ein Konto. Bitte anmelden.");
    if (
      ownerEmail &&
      (await db
        .prepare("SELECT id FROM businesses WHERE owner_email=?")
        .get(ownerEmail))
    )
      fail(
        409,
        "Für diese E-Mail-Adresse besteht bereits ein Konto. Bitte anmelden.",
      );
    const business = { id: randomUUID(), name, owner_phone: ownerPhone };
    await db
      .prepare(
        "INSERT INTO businesses(id,name,owner_phone,password_hash,created_at,owner_email) VALUES(?,?,?,?,?,?)",
      )
      .run(business.id, name, ownerPhone, digest, now(), ownerEmail);
    await db
      .prepare("INSERT INTO business_access(tenant_id,updated_at) VALUES(?,?)")
      .run(business.id, now());
    await db
      .prepare("INSERT INTO profiles(tenant_id,draft,updated_at) VALUES(?,?,?)")
      .run(business.id, JSON.stringify(emptyProfile(business)), now());
    return {
      ...(await createSession(db, business.id)),
      user: {
        id: business.id,
        businessName: name,
        phone: ownerPhone,
        phoneVerified: false,
        role: "owner",
      },
    };
  });
}
export async function login(db, input) {
  const ownerEmail = text(input.email, "E-Mail-Adresse", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail))
    fail(400, "Bitte eine gültige E-Mail-Adresse eingeben.");
  const business = await db
    .prepare("SELECT * FROM businesses WHERE owner_email=?")
    .get(ownerEmail);
  if (!business) {
    scryptSync(
      typeof input.password === "string" ? input.password.slice(0, 256) : "",
      "absent-user-timing-pad",
      64,
    );
    fail(401, "E-Mail-Adresse oder Passwort stimmen nicht.");
  }
  if (!verifyPassword(input.password, business.password_hash))
    fail(401, "E-Mail-Adresse oder Passwort stimmen nicht.");
  return {
    ...(await createSession(db, business.id)),
    user: {
      id: business.id,
      businessName: business.name,
      phone: business.owner_phone,
      phoneVerified: Boolean(business.phone_verified),
      role:
        (
          await db
            .prepare("SELECT role FROM business_access WHERE tenant_id=?")
            .get(business.id)
        )?.role || "owner",
    },
  };
}
export async function sessionFor(db, request) {
  const cookie = (request.headers.cookie || "")
    .split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith("empfang_session="));
  const token = cookie?.slice("empfang_session=".length);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const row = await db
    .prepare(
      "SELECT s.*,b.name,b.owner_phone,b.phone_verified,a.role FROM sessions s JOIN businesses b ON b.id=s.tenant_id JOIN business_access a ON a.tenant_id=b.id WHERE s.token_hash=? AND s.expires_at>?",
    )
    .get(hash(token), Date.now());
  if (!row) return null;
  return {
    tenantId: row.tenant_id,
    tokenHash: row.token_hash,
    csrfToken: row.csrf,
    user: {
      id: row.tenant_id,
      businessName: row.name,
      phone: row.owner_phone,
      phoneVerified: Boolean(row.phone_verified),
      role: row.role,
    },
  };
}
export function sessionCookie(token, secure = false) {
  return `empfang_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secure ? "; Secure" : ""}`;
}
