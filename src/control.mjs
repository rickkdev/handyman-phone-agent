import { randomBytes, randomUUID } from "node:crypto";
import { register, passwordHash, createSession } from "./auth.mjs";
import { transaction } from "./db.mjs";
import {
  fail,
  hash,
  now,
  text,
  phone,
  emptyProfile,
  getProfile,
} from "./domain.mjs";

export async function audit(db, actor, tenantId, action, detail = "") {
  await db
    .prepare("INSERT INTO operator_audit VALUES(?,?,?,?,?,?)")
    .run(randomUUID(), actor, tenantId, action, detail.slice(0, 1000), now());
}

export async function bootstrapOperator(db, config) {
  const operator = await db
    .prepare("SELECT tenant_id FROM business_access WHERE role='operator'")
    .get();
  if (operator) {
    if (config.adminEmail)
      await db
        .prepare("UPDATE businesses SET owner_email=? WHERE id=?")
        .run(config.adminEmail, operator.tenant_id);
    const account = await db
      .prepare("SELECT owner_email FROM businesses WHERE id=?")
      .get(operator.tenant_id);
    if (!account.owner_email)
      throw new Error("Set ADMIN_EMAIL for operator email login.");
    return;
  }
  if (!config.operatorPhone || !config.operatorPassword) {
    if (config.privateEnrollment)
      throw new Error(
        "Set OPERATOR_PHONE and OPERATOR_PASSWORD for first operator setup.",
      );
    return;
  }
  if (
    await db
      .prepare("SELECT id FROM businesses WHERE owner_phone=?")
      .get(phone(config.operatorPhone))
  )
    throw new Error(
      "Operator phone is already an owner account. Use a separate operator identity.",
    );
  if (!config.adminEmail)
    throw new Error("Set ADMIN_EMAIL for operator email login.");
  const result = await register(db, {
    businessName: "Werkannahme Betrieb",
    email: config.adminEmail,
    phone: config.operatorPhone,
    password: config.operatorPassword,
  });
  await transaction(db, async () => {
    await db
      .prepare(
        "UPDATE business_access SET role='operator',owner_verified=1 WHERE tenant_id=?",
      )
      .run(result.user.id);
    await db
      .prepare("DELETE FROM sessions WHERE tenant_id=?")
      .run(result.user.id);
    await audit(db, result.user.id, null, "operator_bootstrap");
  });
}

export async function ownerBusiness(db, id) {
  const row = await db
    .prepare(
      `SELECT b.*,a.status,a.owner_verified FROM businesses b
    JOIN business_access a ON a.tenant_id=b.id WHERE b.id=? AND a.role='owner'`,
    )
    .get(id);
  if (!row) fail(404, "Betrieb nicht gefunden.");
  return row;
}

export async function inviteOwner(db, config, actor, tenantId) {
  await ownerBusiness(db, tenantId);
  const token = randomBytes(32).toString("hex");
  const expiresAt = Date.now() + 24 * 3600000;
  await transaction(db, async () => {
    await db.prepare("DELETE FROM invitations WHERE tenant_id=?").run(tenantId);
    await db.prepare("DELETE FROM sessions WHERE tenant_id=?").run(tenantId);
    await db
      .prepare("INSERT INTO invitations VALUES(?,?,?,NULL,?)")
      .run(hash(token), tenantId, expiresAt, now());
    await audit(
      db,
      actor,
      tenantId,
      "owner_invitation",
      "Previous sessions and invitations revoked",
    );
  });
  return {
    token,
    url: `${config.publicOrigin || ""}/#invite=${token}`,
    expiresAt: new Date(expiresAt).toISOString(),
  };
}

export async function provisionBusiness(db, config, actor, input) {
  const name = text(input.businessName, "Betriebsname", 180);
  const ownerPhone = phone(input.phone);
  const ownerEmail = text(input.email, "E-Mail-Adresse", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail))
    fail(400, "Bitte eine gültige E-Mail-Adresse eingeben.");
  const id = randomUUID();
  const digest = passwordHash(randomBytes(32).toString("hex"));
  await transaction(db, async () => {
    if (
      await db
        .prepare(
          "SELECT id FROM businesses WHERE owner_phone=? UNION SELECT tenant_id FROM whatsapp_recipients WHERE phone=?",
        )
        .get(ownerPhone, ownerPhone)
    )
      fail(409, "Diese Inhabernummer hat bereits ein Konto.");
    if (
      await db
        .prepare("SELECT id FROM businesses WHERE owner_email=?")
        .get(ownerEmail)
    )
      fail(409, "Diese E-Mail-Adresse ist bereits einem Betrieb zugeordnet.");
    await db
      .prepare(
        "INSERT INTO businesses(id,name,owner_phone,password_hash,created_at,owner_email) VALUES(?,?,?,?,?,?)",
      )
      .run(id, name, ownerPhone, digest, now(), ownerEmail);
    await db
      .prepare("INSERT INTO profiles(tenant_id,draft,updated_at) VALUES(?,?,?)")
      .run(
        id,
        JSON.stringify(emptyProfile({ name, owner_phone: ownerPhone })),
        now(),
      );
    await db
      .prepare(
        "INSERT INTO business_access(tenant_id,owner_verified,updated_at) VALUES(?,?,?)",
      )
      .run(id, input.ownerVerified === true ? 1 : 0, now());
    await audit(
      db,
      actor,
      id,
      "business_created",
      input.ownerVerified === true
        ? "Owner identity independently verified by operator"
        : "Owner verification pending",
    );
  });
  return {
    business: {
      id,
      name,
      phone: ownerPhone,
      email: ownerEmail,
      status: "setup",
    },
    invite: config.clerkSecretKey
      ? null
      : await inviteOwner(db, config, actor, id),
  };
}

export async function acceptInvite(db, input) {
  if (typeof input.token !== "string" || !/^[a-f0-9]{64}$/.test(input.token))
    fail(403, "Die Einladung ist ungültig oder abgelaufen.");
  const digest = passwordHash(input.password);
  return await transaction(db, async () => {
    const invite = await db
      .prepare(
        "SELECT * FROM invitations WHERE token_hash=? AND used_at IS NULL AND expires_at>?",
      )
      .get(hash(input.token), Date.now());
    if (!invite) fail(403, "Die Einladung ist ungültig oder abgelaufen.");
    const business = await ownerBusiness(db, invite.tenant_id);
    await db
      .prepare("UPDATE invitations SET used_at=? WHERE token_hash=?")
      .run(now(), invite.token_hash);
    await db
      .prepare("UPDATE businesses SET password_hash=? WHERE id=?")
      .run(digest, business.id);
    await db.prepare("DELETE FROM sessions WHERE tenant_id=?").run(business.id);
    return {
      ...(await createSession(db, business.id)),
      user: {
        id: business.id,
        businessName: business.name,
        phone: business.owner_phone,
        phoneVerified: Boolean(business.phone_verified),
        role: "owner",
      },
    };
  });
}

export async function changeBusiness(db, actor, tenantId, input) {
  const business = await ownerBusiness(db, tenantId);
  const note = text(input.note || "", "Notiz", 1000, true);
  return await transaction(db, async () => {
    if (input.ownerEmail !== undefined) {
      const ownerEmail = text(
        input.ownerEmail,
        "E-Mail-Adresse",
        254,
      ).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail))
        fail(400, "Bitte eine gültige E-Mail-Adresse eingeben.");
      if (business.clerk_user_id && ownerEmail !== business.owner_email)
        fail(
          409,
          "Die E-Mail-Adresse eines verbundenen Clerk-Kontos kann hier nicht geändert werden.",
        );
      const existing = await db
        .prepare("SELECT id FROM businesses WHERE owner_email=? AND id<>?")
        .get(ownerEmail, tenantId);
      if (existing)
        fail(409, "Diese E-Mail-Adresse ist bereits einem Betrieb zugeordnet.");
      await db
        .prepare("UPDATE businesses SET owner_email=? WHERE id=?")
        .run(ownerEmail, tenantId);
      await audit(db, actor, tenantId, "owner_email_updated", ownerEmail);
    }
    if (input.ownerVerified !== undefined) {
      if (typeof input.ownerVerified !== "boolean")
        fail(400, "Inhaberprüfung muss bestätigt oder widerrufen werden.");
      await db
        .prepare(
          "UPDATE business_access SET owner_verified=?,status=CASE WHEN ?=0 THEN 'suspended' ELSE status END,updated_at=? WHERE tenant_id=?",
        )
        .run(
          input.ownerVerified ? 1 : 0,
          input.ownerVerified ? 1 : 0,
          now(),
          tenantId,
        );
      await audit(
        db,
        actor,
        tenantId,
        "owner_verification",
        `${input.ownerVerified}: ${note}`,
      );
    }
    if (input.status !== undefined) {
      if (!["setup", "active", "suspended"].includes(input.status))
        fail(400, "Unbekannter Betriebsstatus.");
      if (input.status === "active") {
        const owner = await ownerBusiness(db, tenantId);
        if (!owner.owner_verified)
          fail(
            409,
            "Bitte zuerst die Identität des Inhabers unabhängig prüfen.",
          );
        if (!(await getProfile(db, tenantId)).approved)
          fail(409, "Bitte zuerst das Betriebsprofil freigeben.");
        if (
          !(await db
            .prepare("SELECT 1 FROM number_assignments WHERE tenant_id=?")
            .get(tenantId))
        )
          fail(409, "Bitte zuerst eine eigene Zielnummer zuordnen.");
      }
      await db
        .prepare(
          "UPDATE business_access SET status=?,updated_at=? WHERE tenant_id=?",
        )
        .run(input.status, now(), tenantId);
      await audit(db, actor, tenantId, `business_${input.status}`, note);
    }
    return { ok: true };
  });
}

export async function assignNumber(db, actor, tenantId, input) {
  await ownerBusiness(db, tenantId);
  const providerId = text(
    input.providerNumberId,
    "Anbieter-Rufnummern-ID",
    150,
  );
  const number = phone(input.number);
  return await transaction(db, async () => {
    const conflict = await db
      .prepare(
        "SELECT tenant_id FROM number_assignments WHERE provider_number_id=? OR number=?",
      )
      .all(providerId, number);
    if (conflict.some((row) => row.tenant_id !== tenantId))
      fail(409, "Die Zielnummer gehört bereits zu einem anderen Betrieb.");
    const active = await db
      .prepare("SELECT 1 FROM calls WHERE tenant_id=? AND status='in_progress'")
      .get(tenantId);
    if (active)
      fail(
        409,
        "Während eines laufenden Anrufs kann die Zuordnung nicht geändert werden.",
      );
    await db
      .prepare("DELETE FROM number_assignments WHERE tenant_id=?")
      .run(tenantId);
    await db
      .prepare("INSERT INTO number_assignments VALUES(?,?,?)")
      .run(providerId, number, tenantId);
    await audit(
      db,
      actor,
      tenantId,
      "number_assigned",
      "Local mapping updated; provider routing not verified",
    );
    return { ok: true };
  });
}

export async function usageFor(db, tenantId) {
  const usage = await db
    .prepare(
      `SELECT COUNT(*) AS calls,COALESCE(SUM(m.duration_seconds),0)/60.0 AS minutes,
    SUM(m.cost) AS cost,SUM(CASE WHEN m.cost IS NULL THEN 1 ELSE 0 END) AS missingCostReports,
    SUM(CASE WHEN m.duration_seconds IS NULL THEN 1 ELSE 0 END) AS missingDurationReports
    FROM calls c LEFT JOIN call_metrics m ON m.call_id=c.id WHERE c.tenant_id=? AND c.source='vapi'
    AND c.created_at>=?`,
    )
    .get(tenantId, new Date().toISOString().slice(0, 7) + "-01T00:00:00.000Z");
  return {
    ...usage,
    currency: "USD",
    period: "current_utc_month",
    costScope: "provider_reported_only",
    monthlyLimit: null,
  };
}

export async function operatorState(db, config) {
  const businesses = await db
    .prepare(
      `SELECT b.id,b.name,b.owner_phone AS phone,b.owner_email AS email,a.status,a.owner_verified AS ownerVerified
    FROM businesses b JOIN business_access a ON a.tenant_id=b.id WHERE a.role='owner' ORDER BY b.created_at,b.id`,
    )
    .all();
  return {
    businesses: await Promise.all(
      businesses.map(async (row) => ({
        ...row,
        ownerVerified: Boolean(row.ownerVerified),
        profileApproved: !!(await getProfile(db, row.id)).approved,
        number:
          (await db
            .prepare(
              "SELECT provider_number_id AS providerNumberId,number FROM number_assignments WHERE tenant_id=?",
            )
            .get(row.id)) || null,
        usage: await usageFor(db, row.id),
        whatsapp: {
          linked: !!(await db
            .prepare("SELECT 1 FROM whatsapp_links WHERE tenant_id=?")
            .get(row.id)),
          optedIn: !!(
            await db
              .prepare(
                "SELECT allowed FROM delivery_preferences WHERE tenant_id=?",
              )
              .get(row.id)
          )?.allowed,
        },
        outbox: await db
          .prepare(
            "SELECT id,kind,state,detail FROM outbox WHERE tenant_id=? ORDER BY created_at DESC LIMIT 50",
          )
          .all(row.id),
      })),
    ),
    operations: await operationsStatus(db, config),
  };
}

export async function operationsStatus(db, config) {
  const staleBefore = new Date(
    Date.now() - ((config.maxCallDurationSeconds || 600) + 300) * 1000,
  ).toISOString();
  return {
    voiceEnabled: !!config.voiceEnabled,
    deliveryEnabled: !!config.deliveryEnabled,
    staleCalls: (
      await db
        .prepare(
          "SELECT COUNT(*) AS count FROM calls WHERE status='report_missing' OR (status='in_progress' AND created_at<?)",
        )
        .get(staleBefore)
    ).count,
    deliveryStates: await db
      .prepare(
        "SELECT state,COUNT(*) AS count FROM outbox WHERE kind IN ('summary','whatsapp_reply') GROUP BY state",
      )
      .all(),
    databaseIntegrity:
      db.dialect === "postgres"
        ? (await db.health()).ok
          ? "ok"
          : "failed"
        : (await db.prepare("PRAGMA quick_check").get()).quick_check,
    recentEvents: await db
      .prepare(
        "SELECT kind,status,detail,created_at AS createdAt FROM operation_events ORDER BY created_at DESC LIMIT 20",
      )
      .all(),
    externalCalendar: "not_connected",
    liveReadiness: "not_verified",
  };
}
