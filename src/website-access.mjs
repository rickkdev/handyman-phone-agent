import { fail, text, now } from "./domain.mjs";
import { transaction } from "./db.mjs";
import { audit } from "./control.mjs";

export function accessEmail(value) {
  const email = text(value, "E-Mail-Adresse", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    fail(400, "Bitte eine gültige E-Mail-Adresse eingeben.");
  return email;
}

export function websiteApproved(db, email) {
  return typeof email === "string" && Boolean(db.prepare(
    "SELECT email FROM website_allowlist WHERE email=?",
  ).get(email.trim().toLowerCase()));
}

export function listWebsiteAccess(db) {
  return db.prepare("SELECT email,created_at AS createdAt FROM website_allowlist ORDER BY email").all();
}

export function changeWebsiteAccess(db, actor, value, approved) {
  const email = accessEmail(value);
  transaction(db, () => {
    if (approved) db.prepare(
      "INSERT INTO website_allowlist(email,created_at) VALUES(?,?) ON CONFLICT(email) DO NOTHING",
    ).run(email, now());
    else db.prepare("DELETE FROM website_allowlist WHERE email=?").run(email);
    audit(db, actor, null, approved ? "website_access_approved" : "website_access_revoked", email);
  });
  return listWebsiteAccess(db);
}
