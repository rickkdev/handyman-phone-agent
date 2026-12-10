import { icon, brand, demoBookingUrl } from "/ui.js";
import { startBrowserVoice } from "/browser-voice.js";
import { landingPage, legalLinks } from "/landing.js";

const $ = (s, root = document) => root.querySelector(s);
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
let session,
  clerk,
  state,
  page = location.hash.slice(1) || "overview",
  authMode = "login",
  operatorState,
  selectedBusiness = null,
  profileTab = "form",
  selectedSlot = null,
  slots = [],
  recorder,
  stream,
  recordedBlob;
let audioGeneration = 0,
  audioUrl = null;
const adminPath = location.pathname.toLowerCase() === "/admin";
const clerkInvitePath =
  location.pathname === "/accept-invitation" ||
  /[?&]__clerk_ticket=/.test(location.search);
let clerkInviteView, clerkSignInView;
let calendarDate = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Berlin",
  }).format(new Date()),
  weekOffset = 0;
const fields = {
  name: "Betriebsname",
  services: "Leistungen",
  serviceArea: "Einsatzgebiet",
  openingHours: "Öffnungszeiten",
  phone: "Geschäftsnummer",
  email: "E-Mail-Adresse",
  faqs: "Häufige Fragen und Antworten",
  appointmentRules: "Regeln für Termine und Rückrufe",
  escalationRules: "Dringende Anliegen und Eskalation",
  unknownAnswer: "Umgang mit unbekannten Antworten",
  timezone: "Zeitzone",
};
const example = {
  name: "Meisterbetrieb Bergmann",
  services: "Sanitär, Heizung, Wartung und kleine Reparaturen",
  serviceArea: "München und 20 km Umgebung",
  openingHours: "Montag bis Freitag, 08:00 bis 17:00 Uhr",
  phone: "+498955501234",
  email: "hallo@example.invalid",
  faqs: "Kostenvoranschlag: Nach einem klärenden Rückruf. Keine pauschalen Preise am Telefon.",
  appointmentRules:
    "Nur Rückrufanfragen aufnehmen. Keine Arbeitstermine oder Auftragsdauer zusagen. Rückruffenster sind 30 Minuten lang. Das ist keine zugesagte Gesprächs- oder Arbeitsdauer.",
  escalationRules:
    "Bei unmittelbarer Gefahr an 112 verweisen. Beschwerden zur Prüfung an den Inhaber geben.",
  unknownAnswer:
    "Keine verlässliche Information vorhanden. Anliegen aufnehmen und Rückruf durch den Betrieb anbieten.",
  timezone: "Europe/Berlin",
  calendarHours: { days: [1, 2, 3, 4, 5], start: "08:00", end: "17:00" },
};
const tz = () =>
  state?.profile?.approved?.timezone ||
  state?.profile?.draft?.timezone ||
  "Europe/Berlin";
const dateKey = (d) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: tz() }).format(d);
const time = (iso) =>
  iso
    ? new Intl.DateTimeFormat("de-DE", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: tz(),
      }).format(new Date(iso))
    : "";
const dayLabel = (iso) =>
  iso
    ? new Intl.DateTimeFormat("de-DE", {
        day: "numeric",
        month: "short",
        timeZone: tz(),
      }).format(new Date(iso))
    : "";
const key = () => crypto.randomUUID();
const badge = (s) =>
  `<span class="tag ${s === "confirmed" ? "green" : s === "requested" ? "amber" : "grey"}">${esc({ requested: "Vorläufig angefragt", confirmed: "Rückruf bestätigt", cancelled: "Storniert" }[s] || s)}</span>`;
function toast(m) {
  $("#toast").textContent = m;
  $("#toast").classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => $("#toast").classList.remove("show"), 4500);
}
function businessPath(path) {
  if (
    session?.user?.role === "operator" &&
    selectedBusiness &&
    /^\/api\/(state|profile(?:\/|$)|callbacks(?:\/|$)|demo\/|availability|blocks(?:\/|$)|assistant|whatsapp\/|voice\/)/.test(
      path,
    )
  )
    return `/api/operator/businesses/${encodeURIComponent(selectedBusiness)}/${path.slice(5)}`;
  return path;
}
async function api(path, body, method) {
  path = businessPath(path);
  const csrfAtStart = session?.csrfToken;
  const token = clerk?.session ? await clerk.session.getToken() : null;
  const r = await fetch(path, {
    method: method || (body ? "POST" : "GET"),
    headers: {
      "Content-Type": "application/json",
      ...(session?.csrfToken ? { "X-CSRF-Token": session.csrfToken } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const d = await r.json();
  if (
    csrfAtStart !== session?.csrfToken &&
    !path.startsWith("/api/auth") &&
    path !== "/api/session"
  )
    throw Error("Die Sitzung hat sich geändert. Bitte erneut anmelden.");
  if (!r.ok) throw Error(d.error || "Die Anfrage ist fehlgeschlagen.");
  return d;
}
async function refresh() {
  const owner = session?.user?.id;
  if (session?.user?.role === "operator" && !selectedBusiness) {
    const next = await api("/api/operator");
    if (owner !== session?.user?.id) return;
    next.websiteAccess = (await api("/api/operator/website-access")).emails;
    operatorState = next;
    renderOperator();
    return;
  }
  const businessAtStart = selectedBusiness;
  const next = await api("/api/state");
  if (owner !== session?.user?.id || businessAtStart !== selectedBusiness)
    return;
  state = next;
  render();
}
function websitePage() {
  return !clerkInvitePath && (["/impressum", "/datenschutz", "/agb"].includes(location.pathname) ||
    (location.pathname === "/" && ["", "#content", "#vorteile", "#so-funktionierts", "#fragen"].includes(location.hash)));
}
async function init() {
  document.querySelector('meta[name="robots"]')?.setAttribute("content", "noindex, nofollow");
  try {
    const auth = await api("/api/auth/config");
    if (auth.publishableKey) await loadClerk(auth.publishableKey);
    session = await api("/api/session");
    await renderSession();
  } catch (e) {
    $("#app").innerHTML =
      `<div class="empty"><h1>Verbindung unterbrochen</h1><p>${esc(e.message)}</p><a class="btn" href="/">Erneut versuchen</a></div>`;
  }
}
async function renderSession() {
  if (websitePage()) {
    if (!session?.user) location.replace("/login");
    const accountLink = $(".option-login");
    if (session?.user?.role === "visitor" && accountLink) {
      accountLink.textContent = "Abmelden";
      accountLink.href = "/login";
      accountLink.onclick = async event => {
        event.preventDefault();
        try {
          await clerk.signOut();
          location.replace("/login");
        } catch (error) {
          toast(error.message);
        }
      };
    }
    return;
  }
  if (clerkInvitePath) renderClerkInvite();
  else if (adminPath) {
    if (session?.user?.role === "operator") await refresh();
    else renderAdminAuth();
  } else if (location.hash.startsWith("#invite=")) renderInvite();
  else if (session?.user?.role === "visitor") {
    location.replace("/");
  } else if (session?.user) {
    if (location.pathname === "/login") {
      page = "overview";
      history.replaceState(null, "", "/#overview");
    }
    await refresh();
  } else renderAuth();
}
async function loadClerk(publishableKey) {
  const domain = atob(publishableKey.split("_")[2]).replace(/\$$/, "");
  const loadScript = (src, key) =>
    new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.crossOrigin = "anonymous";
      if (key) script.dataset.clerkPublishableKey = key;
      script.onload = resolve;
      script.onerror = () => reject(new Error("Clerk konnte nicht geladen werden."));
      document.head.append(script);
    });
  await loadScript(`https://${domain}/npm/@clerk/ui@1/dist/ui.browser.js`);
  await loadScript(`https://${domain}/npm/@clerk/clerk-js@6/dist/clerk.browser.js`, publishableKey);
  await window.Clerk.load({ ui: { ClerkUI: window.__internal_ClerkUICtor } });
  clerk = window.Clerk;
  clerk.addListener(async () => {
    try {
      session = await api("/api/session");
      await renderSession();
    } catch (error) {
      toast(error.message);
    }
  });
}
window.addEventListener("hashchange", () => {
  if (websitePage()) {
    if (!session?.user) location.replace("/login");
    return;
  }
  if (!session) { init(); return; }
  clearAudio();
  page = location.hash.slice(1) || "overview";
  selectedSlot = null;
  if (clerkInvitePath) renderClerkInvite();
  else if (adminPath && session?.user?.role !== "operator") renderAdminAuth();
  else if (location.hash.startsWith("#invite=")) renderInvite();
  else if (session?.user?.role === "operator" && !selectedBusiness)
    renderOperator();
  else if (session?.user?.role === "visitor") location.replace("/");
  else if (session?.user) render();
  else renderAuth();
});
function navigate(next) {
  if (page === next) render();
  else location.hash = next;
}
function heading(t, s, a = "") {
  return `<div class="page-head"><div><h1>${t}</h1><p>${s}</p></div>${a}</div>`;
}
function empty(t, d, i = "phone", a = "") {
  return `<div class="empty">${icon(i)}<h3>${t}</h3><p>${d}</p>${a}</div>`;
}
function renderAuth() {
  if (location.hash === "#auth" || (clerk && location.hash.startsWith("#/"))) {
    const hash = location.hash === "#auth" ? "" : location.hash;
    history.replaceState(null, "", `/login${hash}`);
  }
  if (location.pathname === "/login") return renderLogin();
  document.title = "buerohelfer.ai · Telefonempfang fürs Handwerk";
  history.replaceState(null, "", "/login");
  renderLogin();
}
function renderLogin() {
  if (clerkSignInView?.element.isConnected &&
      clerkSignInView.signedIn === clerk?.isSignedIn) return;
  if (session?.enrollmentMode !== "public") authMode = "login";
  document.title = "Anmelden · buerohelfer.ai";
  $("#app").innerHTML =
    `<div class="login-page">
      <section class="login-panel">
        <header class="login-header">${brand.replace("#overview", "/")}<a class="login-back" href="/">${icon("left")} Zur Startseite</a></header>
        <main class="login-content" id="content">
          <span class="eyebrow">Ihr Betriebsbereich</span>
          <h1>Willkommen zurück.</h1>
          <p class="login-intro">Melden Sie sich mit einer freigegebenen E-Mail-Adresse an, um die Website zu sehen.</p>
          <div class="auth-box">${session?.enrollmentMode === "public" ? `<div class="auth-tabs" role="tablist" aria-label="Kontozugang"><button role="tab" aria-selected="${authMode === "register"}" class="${authMode === "register" ? "active" : ""}" data-auth="register">Konto erstellen</button><button role="tab" aria-selected="${authMode === "login"}" class="${authMode === "login" ? "active" : ""}" data-auth="login">Anmelden</button></div>` : '<p class="notice small">Privater Zugang</p>'}<form id="auth-form">${authMode === "register" ? '<label class="field">Wie heißt Ihr Betrieb?<input name="businessName" placeholder="z. B. Meisterbetrieb Bergmann" required maxlength="120" autocomplete="organization"></label><label class="field">Ihre Kontakt-Mobilnummer<input name="phone" type="tel" placeholder="+491701234567" required autocomplete="tel"></label>' : ""}<label class="field">Ihre E-Mail-Adresse<input name="email" type="email" placeholder="name@ihr-betrieb.de" required maxlength="254" autocomplete="username"><span class="hint">Verwenden Sie eine vom Betreiber freigegebene E-Mail-Adresse.</span></label><label class="field">Passwort<input name="password" type="password" placeholder="Mindestens 12 Zeichen" required minlength="12" autocomplete="${authMode === "register" ? "new-password" : "current-password"}"></label><div id="auth-error" role="alert"></div><button class="btn" type="submit">${authMode === "register" ? "Betrieb einrichten" : "Anmelden"}${icon("arrow")}</button></form><p class="privacy-note">Melden Sie sich mit Ihrem persönlichen Zugang an.</p></div>
          <div class="login-invitation"><p>Noch kein Kunde?<span>Vereinbaren Sie einen Demo-Anruf. Im Gespräch klären wir die Einrichtung und Ihren Zugang.</span></p><a class="login-demo" href="${demoBookingUrl}" target="_blank" rel="noopener noreferrer">Demo vereinbaren ${icon("arrow")}</a></div>
        </main>
        <footer class="login-footer">${icon("shield")} Persönlicher Zugang für Ihren Betrieb</footer>${legalLinks}
      </section>
      <aside class="login-visual" aria-label="Sonnenbeschienene Werkstatt mit einem grünen Telefon">
        <img src="/login-workshop.png" alt="" fetchpriority="high">
        <div class="login-visual-copy"><span class="login-visual-kicker">Weniger Unterbrechung. Mehr Handwerk.</span><h2>Sie machen das Handwerk.<br>Wir machen den Empfang.</h2><p>Damit Sie sich auf das konzentrieren können,<br>was Sie am besten können.</p></div>
      </aside>
    </div>`;
  document.querySelectorAll("[data-auth]").forEach(
    (b) =>
      (b.onclick = () => {
        authMode = b.dataset.auth;
        renderAuth();
      }),
  );
  if (clerk) {
    const mount = document.createElement("div");
    mount.id = "clerk-sign-in";
    clerkSignInView = { element: mount, signedIn: clerk.isSignedIn };
    const box = $(".auth-box");
    box.replaceChildren(mount);
    if (clerk.isSignedIn && !session?.user) {
      mount.innerHTML = '<p class="notice amber">Diese E-Mail-Adresse ist noch nicht für die Website freigegeben. Bitte bitten Sie den Betreiber um Freigabe.</p><button class="btn secondary compact" id="clerk-sign-out">Anderes Konto verwenden</button>';
      $("#clerk-sign-out").onclick = async () => {
        await clerk.signOut();
        renderAuth();
      };
    } else if (new URLSearchParams(location.search).has("sign-up")) {
      clerk.mountSignUp(mount, { signInUrl: "/login", forceRedirectUrl: "/login" });
    } else clerk.mountSignIn(mount, { signUpUrl: "/login?sign-up=1", forceRedirectUrl: "/login" });
    return;
  }
  $("#auth-form").onsubmit = async (e) => {
    e.preventDefault();
    const b = $("button[type=submit]", e.target);
    b.disabled = true;
    try {
      await api(
        "/api/auth/" + authMode,
        Object.fromEntries(new FormData(e.target)),
      );
      session = await api("/api/session");
      page = "overview";
      history.replaceState(null, "", "/#overview");
      await refresh();
    } catch (e) {
      $("#auth-error").innerHTML = `<p class="error">${esc(e.message)}</p>`;
    } finally {
      b.disabled = false;
    }
  };
}
function renderAdminAuth() {
  document.title = "Betreiberzugang · buerohelfer.ai";
  if (clerkSignInView?.element.isConnected &&
      clerkSignInView.signedIn === clerk?.isSignedIn) return;
  if (!clerk) return renderLogin();
  $("#app").innerHTML =
    `<main class="invite-page" id="content"><section class="card auth-box"><header class="access-brand">${brand.replace("#overview", "/")}</header><h1>Betreiberzugang</h1><p>Melden Sie sich mit dem freigegebenen Betreiberkonto an.</p><div id="clerk-admin-sign-in"></div><a class="small muted" href="/">Zur Kundenseite</a></section></main>`;
  const mount = $("#clerk-admin-sign-in");
  clerkSignInView = { element: mount, signedIn: clerk.isSignedIn };
  if (clerk.isSignedIn) {
    mount.innerHTML =
      '<p class="notice amber">Dieses Konto hat keinen Betreiberzugang.</p><button class="btn secondary compact" id="clerk-admin-sign-out">Anderes Konto verwenden</button>';
    $("#clerk-admin-sign-out").onclick = async () => {
      await clerk.signOut();
      renderAdminAuth();
    };
  } else clerk.mountSignIn(mount, {
    forceRedirectUrl: `${location.origin}/admin`,
  });
}
function renderClerkInvite() {
  const ticket = new URLSearchParams(location.search).get("__clerk_ticket");
  const pending = clerk?.session?.status === "pending";
  const view = !ticket && !pending ? "missing" : !clerk ? "unavailable" :
    clerk.isSignedIn ? `signed-in:${session?.user?.role || "unlinked"}` : "signed-out";
  if (clerkInviteView === view) return;
  clerkInviteView = view;
  $("#app").innerHTML =
    '<main class="invite-page" id="content"><section class="card auth-box"><span class="eyebrow">Ihr privater Zugang</span><h1>Einladung annehmen</h1><div id="clerk-invite-content"></div></section></main>';
  const content = $("#clerk-invite-content");
  if (!ticket && !pending) {
    content.innerHTML = '<p>Der Einladungslink fehlt. Öffnen Sie den vollständigen Link aus Ihrer Einladung.</p><a class="btn secondary" href="/">Zur Startseite</a>';
    return;
  }
  if (!clerk) {
    content.innerHTML = '<p>Die Anmeldung ist gerade nicht verfügbar. Versuchen Sie es später mit Ihrem Einladungslink erneut.</p>';
    return;
  }
  if (clerk.isSignedIn) {
    content.innerHTML = `<p>Sie sind bereits mit einem Konto angemeldet. Verwenden Sie für die Einladung das Konto mit der eingeladenen E-Mail-Adresse.</p><button class="btn secondary" id="clerk-invite-sign-out">Anderes Konto verwenden</button>${session?.user?.role === "owner" ? '<button class="btn" id="clerk-invite-continue">Zum eigenen Betrieb</button>' : ""}`;
    $("#clerk-invite-sign-out").onclick = async () => {
      await clerk.signOut();
      renderClerkInvite();
    };
    if (session?.user?.role === "owner")
      $("#clerk-invite-continue").onclick = () => location.replace("/");
    return;
  }
  content.innerHTML = '<p>Richten Sie Ihren persönlichen Zugang mit der eingeladenen E-Mail-Adresse ein.</p><div id="clerk-invitation"></div>';
  clerk.mountSignUp($("#clerk-invitation"), {
    forceRedirectUrl: `${location.origin}/`,
    signInForceRedirectUrl: `${location.origin}/`,
  });
}
function renderInvite() {
  clearAudio();
  const token = location.hash.slice("#invite=".length);
  $("#app").innerHTML =
    `<main class="invite-page" id="content"><section class="card auth-box"><span class="eyebrow">Ihr privater Zugang</span><h1>Einladung annehmen</h1><p>Ihr Betreiber hat den Betrieb vorbereitet. Legen Sie Ihr eigenes Passwort fest. Der Link ist persönlich und zeitlich begrenzt.</p><form id="invite-form"><label class="field">Neues Passwort<input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="256" required></label><button class="btn" type="submit">Zugang einrichten</button><p class="form-status" id="invite-error" role="alert"></p></form><a href="/login">Zur Anmeldung</a></section></main>`;
  $("#invite-form").onsubmit = async (e) => {
    e.preventDefault();
    const button = $("button[type=submit]", e.target);
    button.disabled = true;
    try {
      await api("/api/auth/accept-invite", {
        token,
        password: new FormData(e.target).get("password"),
      });
      session = await api("/api/session");
      selectedBusiness = null;
      page = "overview";
      location.replace("#overview");
      await refresh();
    } catch (error) {
      $("#invite-error").textContent = error.message;
      button.disabled = false;
    }
  };
}
function showInvite(invite) {
  const url =
    invite.url ||
    `${location.origin}/#invite=${encodeURIComponent(invite.token)}`;
  modal(
    "Persönliche Einladung",
    `<p class="small muted">Nur dem geprüften Inhaber über einen vereinbarten privaten Kanal übergeben. Nicht öffentlich teilen.</p><label class="field">Einladungslink<input id="invite-url" readonly value="${esc(url)}"></label><p class="small muted">Gültig bis ${esc(new Date(invite.expiresAt).toLocaleString("de-DE"))}.</p><button class="btn secondary compact" id="copy-invite">Link kopieren</button>`,
  );
  $("#copy-invite").onclick = () => copy(url);
}
function operatorBusinessCard(business) {
  const number = business.number;
  const usage = business.usage || {};
  const failures = (business.outbox || []).filter((item) =>
    ["blocked", "failed", "undelivered", "uncertain", "retry"].includes(
      item.state,
    ),
  );
  return `<section class="card operator-business" data-business-card="${esc(business.id)}"><div class="card-head"><div><h2>${esc(business.name)}</h2><p>${esc(business.phone)}</p></div><span class="tag ${business.status === "active" ? "green" : "amber"}">${esc(serviceLabel(business.status))}</span></div><div class="operator-checks"><span class="tag ${business.ownerVerified ? "green" : "amber"}">${business.ownerVerified ? "Inhaber geprüft" : "Inhaberprüfung offen"}</span><span class="tag ${business.profileApproved ? "green" : "grey"}">${business.profileApproved ? "Wissen freigegeben" : "Wissen noch nicht freigegeben"}</span><span class="tag grey">${business.whatsapp?.linked ? "WhatsApp verknüpft" : "WhatsApp offen"}</span><span class="tag grey">${business.whatsapp?.optedIn ? "Benachrichtigungen erlaubt" : "Benachrichtigungen nicht erlaubt"}</span></div><p class="small muted">${Number(usage.calls || 0)} Anrufe · ${Number(usage.minutes || 0).toFixed(1)} Minuten · ${esc(usageCostLabel(usage))}. Keine monatliche Anrufquote.</p><div class="actions"><button class="btn compact" data-open-business="${esc(business.id)}">Betrieb öffnen</button><button class="btn secondary compact" data-invite-business="${esc(business.id)}">Inhaber einladen</button>${business.ownerVerified ? "" : `<button class="btn secondary compact" data-verify-owner="${esc(business.id)}">Inhaberprüfung dokumentieren</button>`}<button class="btn secondary compact" data-lifecycle="active" data-business="${esc(business.id)}" ${business.status === "active" ? "disabled" : ""}>Aktivieren</button><button class="btn secondary compact" data-lifecycle="suspended" data-business="${esc(business.id)}" ${business.status === "suspended" ? "disabled" : ""}>Pausieren</button></div><details class="operator-number"><summary>KI-Zielnummer zuordnen${number?.number ? ` · ${esc(number.number)}` : ""}</summary><p class="small muted">Lokale Zuordnung. Anbieter-Verbindung separat prüfen. Diese Eingabe kauft keine Nummer und ändert keinen Anbieter-Webhook.</p><form data-number-form="${esc(business.id)}"><div class="form-grid"><label class="field">Vapi-Rufnummer-ID<input name="providerNumberId" required maxlength="150" value="${esc(number?.providerNumberId || "")}"></label><label class="field">KI-Zielnummer<input name="number" type="tel" required placeholder="+493012345678" value="${esc(number?.number || "")}"></label></div><button class="btn secondary compact" type="submit">Zuordnung speichern</button></form></details>${failures.length ? `<details class="operator-number"><summary>${failures.length} offene Zustellaufträge</summary>${failures.map((item) => `<div class="booking-row"><span class="tag amber">${esc(item.state)}</span><p>${esc(item.detail)}</p>${["failed", "undelivered", "blocked"].includes(item.state) ? `<button class="btn secondary compact" data-retry-delivery="${esc(item.id)}">Erneut prüfen</button>` : ""}${item.state === "uncertain" ? '<p class="small muted">Annahme unklar. Vor einem erneuten Versand im Anbieterprotokoll abgleichen.</p>' : ""}</div>`).join("")}</details>` : ""}</section>`;
}
function renderOperator() {
  document.title = "Betreiberbereich · buerohelfer.ai";
  if (!operatorState || session?.user?.role !== "operator") return;
  const businesses = operatorState.businesses || [];
  $("#app").innerHTML =
    `<main class="operator-main" id="content" tabindex="-1"><header class="operator-header">${brand}<div class="actions"><span class="tag grey">Betreiberbereich</span><button class="btn secondary compact" id="operator-refresh">Aktualisieren</button><button class="icon-btn" id="operator-logout" aria-label="Abmelden">${icon("logout")}</button></div></header>${heading("Ihre Betriebe", "Gemeinsam einrichten, Wissen freigeben, Anschluss prüfen und manuell aktivieren.")}<div class="notice small">Vertrag und Zahlung verwalten Sie separat. Aktivierung ist Ihre Entscheidung. Eine lokale Nummernzuordnung beweist noch keine echte Verbindung. Pausieren stoppt neue KI-Anrufe, ändert aber keine Rufumleitung beim Kunden.</div><div class="operator-layout"><section class="card"><h2>Betrieb anlegen</h2><form id="create-business-form"><label class="field">Betriebsname<input name="businessName" maxlength="180" autocomplete="organization" required></label><label class="field">Inhaber-Mobilnummer<input name="phone" type="tel" placeholder="+491701234567" required></label><label class="check"><input type="checkbox" name="ownerVerified">Identität des Inhabers unabhängig geprüft</label><p class="small muted">Zum Beispiel im persönlichen Gespräch mit dem tatsächlichen Inhaber. Eine eingetragene Nummer allein ist keine Identitätsprüfung.</p><button class="btn" type="submit">Privaten Betrieb anlegen</button><p class="form-status" id="operator-error" role="alert"></p></form><hr class="divider"><h2>Betriebszustand</h2><div id="operator-operations" class="small muted">${operatorOperations(operatorState.operations)}</div></section><div class="stack">${businesses.map(operatorBusinessCard).join("") || '<section class="card"><h2>Noch kein Betrieb angelegt</h2><p class="small muted">Legen Sie Ihren ersten Betrieb an und prüfen Sie das Wissen gemeinsam mit dem Inhaber.</p></section>'}</div></div></main>`;
  const access = document.createElement("section");
  access.className = "card website-access";
  access.innerHTML = `<h2>Website-Zugang</h2><p class="small muted">Nur angemeldete Personen mit freigegebener E-Mail-Adresse können die Website sehen. Der Betreiber behält immer Zugang. Eine Freigabe gewährt keinen Zugriff auf Betriebsdaten.</p><form id="website-access-form"><label class="field">E-Mail-Adresse freigeben<input name="email" type="email" required maxlength="254" autocomplete="email" placeholder="name@beispiel.de"></label><button class="btn compact" type="submit">E-Mail freigeben</button><p id="website-access-error" class="form-status" role="alert"></p></form><div id="website-access-list">${(operatorState.websiteAccess || []).map(entry => `<div class="booking-row"><span>${esc(entry.email)}</span><button class="btn secondary compact" data-revoke-email="${esc(entry.email)}" type="button">Zugang entziehen</button></div>`).join("") || '<p class="small muted">Noch keine E-Mail-Adressen freigegeben.</p>'}</div>`;
  $(".operator-layout").before(access);
  $("#website-access-form").onsubmit = async event => {
    event.preventDefault();
    const button = event.target.querySelector("button");
    button.disabled = true;
    try {
      await api("/api/operator/website-access", { email: new FormData(event.target).get("email") });
      await refresh();
      toast("Website-Zugang freigegeben.");
    } catch (error) {
      $("#website-access-error").textContent = error.message;
      button.disabled = false;
    }
  };
  document.querySelectorAll("[data-revoke-email]").forEach(button => {
    button.onclick = async () => {
      button.disabled = true;
      try {
        await api("/api/operator/website-access", { email: button.dataset.revokeEmail }, "DELETE");
        await refresh();
        toast("Website-Zugang entzogen.");
      } catch (error) {
        toast(error.message);
        button.disabled = false;
      }
    };
  });
  const ownerEmail = document.createElement("label");
  ownerEmail.className = "field";
  ownerEmail.innerHTML = 'Inhaber-E-Mail<input name="email" type="email" autocomplete="email" required maxlength="254">';
  $("#create-business-form input[name=phone]").closest(".field").before(ownerEmail);
  for (const business of businesses) {
    const card = $(`[data-business-card="${business.id}"]`);
    if (!card) continue;
    const details = document.createElement("details");
    details.className = "operator-number";
    details.innerHTML = `<summary>Einladungs-E-Mail</summary><form data-owner-email="${esc(business.id)}"><label class="field">Inhaber-E-Mail<input name="ownerEmail" type="email" autocomplete="email" required maxlength="254" value="${esc(business.email || "")}"></label><button class="btn secondary compact" type="submit">E-Mail speichern</button></form>`;
    card.append(details);
  }
  const action = (work) => async (e) => {
    e?.preventDefault();
    try {
      await work(e);
    } catch (error) {
      toast(error.message);
    }
  };
  $("#operator-refresh").onclick = action(() => refresh());
  $("#operator-logout").onclick = action(async () => {
    if (session.authMethod === "clerk") await clerk.signOut();
    else await api("/api/auth/logout", {});
    session = null;
    state = null;
    operatorState = null;
    selectedBusiness = null;
    if (adminPath) renderAdminAuth();
    else renderAuth();
  });
  document.querySelectorAll("[data-owner-email]").forEach((form) => {
    form.onsubmit = action(async (event) => {
      await api(`/api/operator/businesses/${form.dataset.ownerEmail}`, {
        ownerEmail: new FormData(form).get("ownerEmail"),
      }, "PATCH");
      await refresh();
      toast("Einladungs-E-Mail gespeichert.");
    });
  });
  $("#create-business-form").onsubmit = async (e) => {
    e.preventDefault();
    const button = $("button[type=submit]", e.target);
    button.disabled = true;
    try {
      const fields = Object.fromEntries(new FormData(e.target));
      const result = await api("/api/operator/businesses", {
        businessName: fields.businessName,
        phone: fields.phone,
        email: fields.email,
        ownerVerified: fields.ownerVerified === "on",
      });
      await refresh();
      if (result.invite) showInvite(result.invite);
      toast("Privater Betrieb angelegt.");
    } catch (error) {
      $("#operator-error").textContent = error.message;
      button.disabled = false;
    }
  };
  document.querySelectorAll("[data-open-business]").forEach((button) => {
    button.onclick = action(async () => {
      selectedBusiness = button.dataset.openBusiness;
      page = "profile";
      location.hash = "profile";
      await refresh();
    });
  });
  document.querySelectorAll("[data-invite-business]").forEach((button) => {
    button.onclick = action(async () =>
      showInvite(
        await api(
          `/api/operator/businesses/${button.dataset.inviteBusiness}/invite`,
          {},
        ),
      ),
    );
  });
  document.querySelectorAll("[data-verify-owner]").forEach((button) => {
    button.onclick = () =>
      modal(
        "Inhaberprüfung dokumentieren",
        `<p class="small">Bestätigen Sie nur nach unabhängiger Prüfung, dass diese Person den Betrieb vertritt.</p><form id="verify-owner-form"><label class="field">Prüfvermerk<input name="note" maxlength="500" required placeholder="Zum Beispiel persönlich mit Inhaber geprüft"></label><button class="btn" type="submit">Prüfung bestätigen</button></form>`,
      );
    button.addEventListener("click", () => {
      $("#verify-owner-form").onsubmit = action(async (event) => {
        await api(
          `/api/operator/businesses/${button.dataset.verifyOwner}`,
          { ownerVerified: true, note: new FormData(event.target).get("note") },
          "PATCH",
        );
        $("#modal").close();
        await refresh();
      });
    });
  });
  document.querySelectorAll("[data-lifecycle]").forEach((button) => {
    button.onclick = () => {
      const active = button.dataset.lifecycle === "active";
      modal(
        active ? "Betrieb aktivieren" : "Betrieb pausieren",
        `<p class="small">${active ? "Bestätigen Sie den separat abgeschlossenen Vertrag und die vereinbarte Aktivierung. Betriebswissen, Inhaberprüfung und Nummernzuordnung müssen vollständig sein." : "Neue KI-Anrufe werden abgewiesen. Bereits gespeicherte Anliegen bleiben erhalten. Die Rufumleitung beim Kunden muss bei Bedarf separat zurückgestellt werden."}</p><form id="lifecycle-form"><label class="field">Vermerk<input name="note" maxlength="500" required></label><button class="btn" type="submit">${active ? "Aktivierung bestätigen" : "Pausierung bestätigen"}</button></form>`,
      );
      $("#lifecycle-form").onsubmit = action(async (event) => {
        await api(
          `/api/operator/businesses/${button.dataset.business}`,
          {
            status: button.dataset.lifecycle,
            note: new FormData(event.target).get("note"),
          },
          "PATCH",
        );
        $("#modal").close();
        await refresh();
      });
    };
  });
  document.querySelectorAll("[data-number-form]").forEach((form) => {
    form.onsubmit = action(async (event) => {
      await api(
        `/api/operator/businesses/${form.dataset.numberForm}/number`,
        Object.fromEntries(new FormData(event.target)),
        "PUT",
      );
      await refresh();
      toast("Zuordnung gespeichert. Anbieter-Verbindung separat prüfen.");
    });
  });
  document.querySelectorAll("[data-retry-delivery]").forEach((button) => {
    button.onclick = action(async () => {
      await api(
        `/api/operator/outbox/${button.dataset.retryDelivery}/retry`,
        {},
      );
      await refresh();
    });
  });
  $("#content").focus?.({ preventScroll: true });
}
function operatorOperations(operations = {}) {
  const disk = operations.storage?.storage;
  const backup = operations.storage?.backup;
  return `<p>Letzter Abruf ${esc(new Date().toLocaleString("de-DE"))}</p><p>Telefonempfang ${operations.voiceEnabled ? "freigeschaltet" : "gesperrt"}. WhatsApp-Versand ${operations.deliveryEnabled ? "freigeschaltet" : "gesperrt"}.</p><p>Datenprüfung ${operations.databaseIntegrity === "ok" ? "in Ordnung" : "noch nicht bestätigt"}. ${Number(operations.staleCalls || 0)} Anrufe ohne rechtzeitigen Abschluss.</p><p>${disk?.checked ? `Freier Speicher ${(disk.freeBytes / 1024 / 1024).toFixed(0)} MB${disk.lowSpace ? ". Achtung: Speicher wird knapp." : "."}` : "Speicherprüfung noch nicht verfügbar."}</p><p>${!backup?.enabled ? "Datensicherung nicht aktiviert." : backup.failed || backup.stale ? "Datensicherung erfordert Prüfung." : "Datensicherung aktuell."} ${backup?.offHostConfigured ? (backup.offHostStale ? "Externe Sicherung überfällig." : "Externes Sicherungsziel eingerichtet.") : "Externes Sicherungsziel fehlt."}</p><p>Live-Abnahme noch nicht bestätigt. Freischaltung allein ist kein Nachweis echter Telefonie oder Zustellung.</p>${(
    operations.recentEvents || []
  )
    .filter((event) => ["failed", "error", "warning"].includes(event.status))
    .slice(0, 5)
    .map((event) => `<p class="error">${esc(event.detail)}</p>`)
    .join("")}`;
}
const navItems = [
  ["overview", "home", "Übersicht"],
  ["calls", "phone", "Anrufe"],
  ["calendar", "calendar", "Rückrufkalender"],
  ["profile", "book", "Betriebswissen"],
  ["whatsapp", "chat", "WhatsApp"],
  ["forwarding", "forward", "Rufumleitung"],
];
function render() {
  if (session?.user?.role === "operator" && !selectedBusiness)
    return renderOperator();
  if (!state) return;
  document.title = "Ihr Betrieb · buerohelfer.ai";
  const name =
    state.profile.draft.name || session.user.businessName || "Ihr Betrieb";
  const pending = state.callbacks.filter(
    (x) => x.status === "requested",
  ).length;
  $("#app").innerHTML =
    `<div class="shell"><aside class="sidebar" id="sidebar">${brand}<div class="business-switch"><div class="avatar">${esc(name.slice(0, 2).toUpperCase())}</div><div><strong>${esc(name)}</strong><small>${session.user.role === "operator" ? "Betreiberansicht" : "Ihr Betriebsbereich"}</small></div></div>${session.user.role === "operator" ? '<button class="btn secondary compact operator-return" id="back-businesses">Alle Betriebe</button>' : ""}<div class="nav-label">ARBEITSPLATZ</div><nav class="nav" aria-label="Hauptnavigation">${navItems.map(([id, i, label]) => `<a href="#${id}" ${page === id ? 'aria-current="page"' : ""} class="${page === id ? "active" : ""}">${icon(i)}${label}${id === "calendar" && pending ? `<span class="count">${pending}</span>` : ""}</a>`).join("")}</nav><div class="sidebar-foot"><nav class="nav"><a href="#settings" class="${page === "settings" ? "active" : ""}">${icon("settings")}Einstellungen</a></nav><div class="sidebar-help"><h3>Ein guter Empfang beginnt hier.</h3><p>Hinterlegen Sie, was Ihr Betrieb kann und wann Sie zurückrufen.</p><a class="btn secondary compact" href="#profile">Betriebswissen pflegen ${icon("arrow")}</a></div><div class="owner"><div class="avatar">IN</div><div><strong>${session.user.role === "operator" ? "Betreiberkonto" : "Inhaberkonto"}</strong><small>Mit Passwort geschützt</small></div><button class="icon-btn" id="logout" aria-label="Abmelden">${icon("logout")}</button></div></div></aside><div class="workspace"><header class="topbar"><button class="icon-btn mobile-menu" id="mobile-menu" aria-label="Menü öffnen">${icon("menu")}</button><div class="breadcrumb"><span>Mein Betrieb</span><span>/</span><strong>${esc(navItems.find((x) => x[0] === page)?.[2] || "Einstellungen")}</strong></div><div class="topbar-actions"><button class="btn secondary compact" data-reception>${icon("phone")}Demo-Anruf</button><span>Geschützter Betriebsbereich</span><span class="tag ${state.service?.status === "active" ? "green" : "grey"}"><span class="dot"></span>${esc(serviceLabel(state.service?.status))}</span></div></header><main class="main" id="content" tabindex="-1">${view()}<footer class="footer"><span>buerohelfer.ai</span><span>Verbindungsstatus unter Einstellungen</span>${legalLinks}</footer></main></div></div>`;
  if (session.user.role === "operator")
    $("#back-businesses").onclick = async () => {
      clearAudio();
      selectedBusiness = null;
      state = null;
      page = "overview";
      location.hash = "overview";
      await refresh();
    };
  $("#logout").onclick = async () => {
    clearAudio();
    if (session.authMethod === "clerk") await clerk.signOut();
    else await api("/api/auth/logout", {});
    session = null;
    state = null;
    selectedBusiness = null;
    operatorState = null;
    renderAuth();
  };
  $("#mobile-menu").onclick = (e) => {
    e.stopPropagation();
    $("#sidebar").classList.toggle("open");
  };
  document.onclick = (e) => {
    if (!e.target.closest("#sidebar") && !e.target.closest("#mobile-menu"))
      $("#sidebar")?.classList.remove("open");
  };
  bindPage();
}
function view() {
  switch (page) {
    case "calls":
      return callsView();
    case "profile":
      return profileView();
    case "calendar":
      return calendarView();
    case "whatsapp":
      return whatsappView();
    case "forwarding":
      return forwardingView();
    case "settings":
      return settingsView();
    default:
      return overviewView();
  }
}
function overviewView() {
  const approved = state.profile.approved,
    pending = state.callbacks.filter((c) => c.status === "requested"),
    confirmed = state.callbacks.filter((c) => c.status === "confirmed");
  return `<div class="date-label">${esc(new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date()))}</div>${heading("Alles Wichtige. Gut im Blick.", "Ihr Empfang, Ihre Anrufe und die nächsten Rückrufe.", '<button class="btn secondary" data-reception>' + icon("phone") + "Empfang testen</button>")}<div class="welcome"><div><span class="eyebrow">${approved ? "Ihr Empfang ist vorbereitet" : "Ihr neuer Mitarbeiter am Telefon"}</span><h2>${approved ? "Ihr Wissen ist freigegeben." : "Immer ein offenes Ohr für Ihre Kunden."}</h2><p>${approved ? "Der Empfang nutzt Ihren freigegebenen Wissensstand. Verbindungen und Dienststatus sehen Sie unter Einstellungen." : "Erzählen Sie uns von Ihrem Betrieb. Ihr Empfang nutzt nur Informationen, die Sie geprüft und freigegeben haben."}</p><a class="btn" href="#${approved ? "forwarding" : "profile"}">${approved ? "Anschluss vorbereiten" : "Betrieb kennenlernen"}${icon("arrow")}</a></div><div class="welcome-art" aria-hidden="true"><div class="phone-tile">${icon("phone")}</div><div class="art-check">${icon("check")}</div></div></div><div class="stats">${[
    [
      "Erfasste Gespräche",
      state.calls.length,
      "phone",
      "Inklusive gekennzeichneter Tests",
    ],
    ["Rückrufanfragen", pending.length, "clock", "Warten auf Ihre Bestätigung"],
    [
      "Bestätigte Rückrufe",
      confirmed.length,
      "calendar",
      "Keine Arbeitstermine",
    ],
    [
      "Betriebswissen",
      approved ? "Freigegeben" : "Entwurf",
      "book",
      approved
        ? "Für freigegebene Antworten"
        : "Wird erst nach Ihrer Prüfung aktiv",
    ],
  ]
    .map(
      ([label, n, i, note]) =>
        `<div class="card stat"><div class="stat-top">${label}${icon(i)}</div><strong ${typeof n === "string" ? 'style="font-size:23px;margin-top:19px"' : ""}>${n}</strong><small>${note}</small></div>`,
    )
    .join(
      "",
    )}</div><div class="dashboard-grid"><div class="stack"><section class="card"><div class="card-head"><div><h2>Die letzten Anrufe</h2><p>Das Anliegen bleibt. Sie können weiterarbeiten.</p></div><a class="btn ghost compact" href="#calls">Alle ansehen ${icon("arrow")}</a></div>${callRows(state.calls.slice(0, 4))}</section><section class="card"><div class="card-head"><div><h2>Als Nächstes zurückrufen</h2><p>Bestätigte und vorläufige Rückruffenster.</p></div><a href="#calendar" class="btn ghost compact">Kalender ${icon("arrow")}</a></div>${
    state.callbacks
      .filter((c) => c.status !== "cancelled")
      .slice(0, 3)
      .map(bookingRow)
      .join("") ||
    empty(
      "Noch nichts auf dem Zettel",
      "Neue Rückrufanfragen erscheinen hier.",
      "calendar",
    )
  }</section></div><div class="stack"><section class="card"><div class="card-head"><div><h2>Ihr Empfang wird startklar</h2><p>Schritt für Schritt zu weniger Unterbrechungen.</p></div><span class="tag green">${approved ? 1 : 0} / 3</span></div>${[
    [
      !!approved,
      "Betrieb kennenlernen",
      "Leistungen, Zeiten und Antworten freigeben.",
      "profile",
    ],
    [
      false,
      "Rufumleitung vorbereiten",
      "Ihre Nummer bleibt. Ihr Telefon klingelt zuerst.",
      "forwarding",
    ],
    [
      false,
      "WhatsApp verbinden",
      "Empfängernummer und Anrufhinweise einrichten.",
      "whatsapp",
    ],
  ]
    .map(
      ([done, t, d, dest], i) =>
        `<div class="step ${done ? "done" : ""}"><span class="step-num">${done ? icon("check") : i + 1}</span><div><strong>${t}</strong><p>${d}</p><a href="#${dest}" class="btn secondary compact">${done ? "Ansehen" : "Einrichten"} ${icon("arrow")}</a></div></div>`,
    )
    .join(
      "",
    )}</section><section class="card"><h2>Ihre Verbindungen</h2>${integrationRows()}</section></div></div>`;
}
function integrationRows() {
  const integration = state.integration || {};
  return [
    ["phone", "Telefonempfang", integration.voice || "not_connected"],
    ["chat", "WhatsApp Business", integration.whatsapp || "not_connected"],
    [
      "calendar",
      "Externer Kalender",
      integration.externalCalendar || "not_connected",
    ],
  ]
    .map(
      ([i, title, status]) =>
        `<div class="integration-row"><div class="integration-mark">${icon(i)}</div><div><strong>${title}</strong><p>${esc(connectionLabel(status))}</p></div><span class="tag ${status === "connected" || status === "verified" ? "green" : "grey"}">${esc(connectionLabel(status))}</span></div>`,
    )
    .join("");
}
function connectionLabel(status) {
  return (
    {
      not_connected: "Nicht verbunden",
      assigned_not_verified: "Zugeordnet, nicht live geprüft",
      linked_delivery_disabled: "Verknüpft, Versand gesperrt",
      linked: "Inhabernummer verknüpft",
      connected: "Anbieter verbunden",
      enabled_not_verified: "Aktiviert, noch nicht live geprüft",
      verified: "Live geprüft",
      disabled: "Deaktiviert",
      enabled: "Aktiviert",
    }[status] || status
  );
}
function serviceLabel(status) {
  return (
    { setup: "In Einrichtung", active: "Aktiv", suspended: "Pausiert" }[
      status
    ] || "In Einrichtung"
  );
}
function usageCostLabel(usage) {
  if (!usage.calls) return "Noch keine echten Anrufe";
  if (usage.cost == null) return "Kosten noch nicht gemeldet";
  return `${usage.cost} USD gemeldete Anbieterkosten${usage.missingCostReports ? `, ${usage.missingCostReports} Kostenmeldungen fehlen` : ""}${usage.missingDurationReports ? `, ${usage.missingDurationReports} Zeitmeldungen fehlen` : ""}`;
}
function callRows(calls) {
  return calls.length
    ? `<div class="row-list">${calls.map((c) => `<button class="call-row" data-call="${esc(c.id)}"><div class="call-icon">${icon("phone")}</div><div class="call-info"><strong>${esc(c.callerName || "Anrufer")}</strong><p>${esc(c.summary || c.question || "Gespräch erfasst")}</p></div><div class="call-meta"><span>${esc(dayLabel(c.createdAt))} · ${esc(time(c.createdAt))}</span><span class="tag grey">${c.source === "browser_demo" ? "Browser-Demo" : c.simulated || c.source === "simulation" ? "Simulierter Anruf" : "Gespräch"}</span></div>${icon("chevron")}</button>`).join("")}</div>`
    : empty(
        "Hier wartet kein Kunde vergeblich",
        "Testen Sie Ihren Empfang mit einer lokalen Anfrage.",
        "phone",
        '<button class="btn secondary" data-reception>Ersten Empfangstest starten</button>',
      );
}
function callsView() {
  return `${heading("Anrufe mit Überblick.", "Jedes Anliegen an einem Ort. Ohne gespeicherte Gesprächsaufnahme.", '<button class="btn" data-reception>' + icon("plus") + "Empfang testen</button>")}<div class="notice" style="margin-bottom:23px">Lokale Empfangstests sind als Simulation gekennzeichnet. Es werden keine echten Anrufe aufgebaut. Der Empfang antwortet ausschließlich aus Ihrem freigegebenen Profil.</div><section class="card"><div class="card-head"><div><h2>Gesprächsübersicht</h2><p>${state.calls.length} gespeicherte Gespräche</p></div></div>${callRows(state.calls)}</section>`;
}
function field(k, v, area = false) {
  return `<label class="field ${area ? "span-2" : ""}">${fields[k]}${area ? `<textarea name="${k}" maxlength="10000">${esc(v)}</textarea>` : `<input name="${k}" value="${esc(v)}" ${k === "email" ? 'type="email"' : k === "phone" ? 'type="tel"' : ""} maxlength="500">`}</label>`;
}
function profileView() {
  const p = state.profile.draft;
  return `${heading("Ihr Betrieb. Sein Wissen.", "Eine gemeinsame Grundlage für Web, WhatsApp und Telefon.")}<div class="profile-layout"><div class="stack"><section class="card"><div class="card-head"><div><h2>Erzählen Sie von Ihrem Betrieb</h2><p>Schreiben, sprechen oder Schritt für Schritt ausfüllen.</p></div><span class="tag amber">Entwurf · Version ${state.profile.version}</span></div><div class="profile-source-tabs" role="tablist" aria-label="Informationen erfassen">${[
    ["form", "Geführtes Formular"],
    ["text", "In eigenen Worten"],
    ["voice", "Sprachnotiz"],
  ]
    .map(
      ([id, label]) =>
        `<button role="tab" aria-selected="${profileTab === id}" data-profile-tab="${id}" class="${profileTab === id ? "active" : ""}">${label}</button>`,
    )
    .join(
      "",
    )}</div>${profileTab === "form" ? profileForm(p) : profileTab === "text" ? '<form id="extract-form"><label class="field">Was sollte Ihr Empfang wissen?<textarea name="text" style="min-height:220px" placeholder="Leistungen: Sanitär und Heizung" required></textarea><span class="hint">Die lokale Extraktion erkennt Feldnamen, z. B. „Leistungen: Sanitär und Heizung“. Freie Angaben, die nicht zugeordnet werden, werden zur Klärung angezeigt.</span></label><label class="check"><input id="ai-consent" type="checkbox">Ich willige ein, diesen Text und den bisherigen Profilentwurf zur KI-Auswertung an Vapi zu übertragen. Ohne Zustimmung bleibt die Auswertung lokal und regelbasiert.</label><button class="btn" type="submit">Als Entwurf übernehmen ' + icon("arrow") + '</button><div class="form-status" id="extract-status"></div></form>' : voicePanel()}<hr class="divider"><button class="btn ghost compact" id="example-profile">Beispieldaten ins Formular laden</button><p class="small muted" style="margin:9px 0 0">Beispieldaten sind fiktiv. Erst Speichern und Freigeben aktiviert sie.</p></section></div><aside class="profile-sidebar stack"><section class="card"><div class="card-head"><h2>Prüfen & freigeben</h2>${icon("shield")}</div><p class="small muted">Änderungen bleiben Entwurf. Ihr Empfang nutzt weiter den zuletzt freigegebenen Stand.</p>${state.profile.gaps.length ? `<div class="notice amber">Bitte ergänzen oder klären<ul class="gaps">${state.profile.gaps.map((g) => `<li>${esc(g)}</li>`).join("")}</ul></div>` : '<div class="notice">Alle Pflichtangaben sind vorhanden. Prüfen Sie Inhalt und Rückrufzeiten.</div>'}<label class="check"><input id="approve-check" type="checkbox">Ich habe den gespeicherten Entwurf geprüft. Der Empfang darf diese Informationen verwenden.</label><button class="btn" id="approve-profile" style="width:100%" disabled>Gespeicherten Entwurf freigeben ${icon("check")}</button><div id="profile-status" class="form-status" role="status"></div></section><section class="card"><h2>Aktuell im Empfang</h2>${state.profile.approved ? `<span class="tag green">Freigegebener Wissensstand</span><dl class="profile-summary">${["name", "services", "openingHours", "serviceArea", "unknownAnswer"].map((k) => `<dt>${fields[k]}</dt><dd>${esc(state.profile.approved[k])}</dd>`).join("")}</dl>` : '<p class="small muted">Noch kein freigegebenes Betriebswissen. Ein Empfangstest ist erst nach der Freigabe möglich.</p>'}</section></aside></div>`;
}
function profileForm(p) {
  return `<form id="profile-form"><div class="section-title">Ihr Betrieb</div><div class="form-grid">${["name", "phone", "email", "serviceArea", "services", "openingHours"].map((k) => field(k, p[k], ["services", "openingHours"].includes(k))).join("")}</div><div class="section-title" style="margin-top:12px">Antworten & Grenzen</div>${["faqs", "appointmentRules", "escalationRules", "unknownAnswer"].map((k) => field(k, p[k], true)).join("")}<div class="section-title">Interner Rückrufkalender</div><p class="small muted">Diese Regeln bestimmen freie Rückruffenster. Sie dürfen von Ihren allgemeinen Öffnungszeiten abweichen.</p><div class="form-grid"><label class="field">Zeitzone<select name="timezone">${[...new Set([p.timezone, "Europe/Berlin", "Europe/Vienna", "Europe/Zurich", "UTC", "America/New_York"])].map((t) => `<option ${p.timezone === t ? "selected" : ""}>${t}</option>`).join("")}</select></label><fieldset class="field weekday-field"><legend>Rückruftage</legend><div class="weekday-picks">${[
    [1, "Mo"],
    [2, "Di"],
    [3, "Mi"],
    [4, "Do"],
    [5, "Fr"],
    [6, "Sa"],
    [0, "So"],
  ]
    .map(
      ([day, label]) =>
        `<label><input type="checkbox" name="calendarDay" value="${day}" ${p.calendarHours.days.includes(day) ? "checked" : ""}>${label}</label>`,
    )
    .join(
      "",
    )}</div></fieldset><label class="field">Rückrufe ab<input type="time" name="calendarStart" value="${esc(p.calendarHours.start)}" required></label><label class="field">Rückrufe bis<input type="time" name="calendarEnd" value="${esc(p.calendarHours.end)}" required></label></div><button class="btn" type="submit">Entwurf speichern ${icon("check")}</button><div class="form-status" id="save-status" role="status"></div></form>`;
}
function voicePanel() {
  return `<p class="small muted">Erzählen Sie, was Sie anbieten, wo Sie arbeiten und wie Ihr Empfang mit Anfragen umgehen soll. Ihre Notiz wird zunächst nur in diesem Browser aufgenommen.</p><div class="record-area"><button class="record-button" id="record" aria-label="Sprachnotiz aufnehmen">${icon("mic")}</button><strong id="record-label" class="small">Tippen und von Ihrem Betrieb erzählen</strong><p>Maximal 2 Minuten · Mikrofonfreigabe erforderlich</p><div id="audio-preview"></div></div><label class="check"><input type="checkbox" id="audio-consent">Ich willige ein, diese Aufnahme an ElevenLabs zur Transkription zu übertragen, um einen prüfbaren Betriebsentwurf zu erstellen.</label><button class="btn" id="transcribe" disabled>Aufnahme transkribieren ${icon("arrow")}</button><p class="form-status" id="audio-status" role="status">Erst die Freigabe überträgt Audio. Eine fehlende Anbieteranbindung wird angezeigt.</p>`;
}
function bookingRow(c) {
  return `<article class="booking-row">${badge(c.status)}<h3>${esc(c.callerName || "Rückruf")}</h3><p>${esc(dayLabel(c.start))}, ${esc(time(c.start))}–${esc(time(c.end))} Uhr</p><p>${esc(c.reason)}</p><p>${esc(c.callerPhone)}</p>${c.status !== "cancelled" ? `<div class="actions">${c.status === "requested" ? `<button class="btn secondary compact" data-confirm="${esc(c.id)}">Rückruf bestätigen</button>` : ""}<button class="btn ghost compact" data-cancel="${esc(c.id)}">Stornieren</button></div>` : ""}</article>`;
}
function weekDates() {
  const date = new Date(calendarDate + "T12:00:00Z");
  date.setUTCDate(
    date.getUTCDate() - ((date.getUTCDay() + 6) % 7) + weekOffset * 7,
  );
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(date);
    d.setUTCDate(d.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  });
}
function calendarView() {
  const days = weekDates();
  return `${heading("Zeit für einen Rückruf.", "Freie Fenster anbieten. Wünsche vormerken. Rückrufe bewusst bestätigen.", '<button class="btn secondary" id="new-block">' + icon("plus") + "Zeit blockieren</button>")}<div class="notice" style="margin-bottom:23px">Interner Kalender · ${esc(tz())}. Keine Verbindung zu Google, Microsoft oder einem anderen externen Kalender. Ein Rückruf ist kein Arbeitstermin.</div><section class="card"><div class="calendar-toolbar"><div class="actions"><button class="icon-btn" id="prev-week" aria-label="Vorherige Woche">${icon("left")}</button><strong>${esc(dayLabel(days[0] + "T12:00Z"))} – ${esc(dayLabel(days[6] + "T12:00Z"))}</strong><button class="icon-btn" id="next-week" aria-label="Nächste Woche">${icon("chevron")}</button></div><button class="btn secondary compact" id="calendar-today">Heute</button></div><div class="week-days">${days
    .map(
      (d) =>
        `<button class="day ${d === dateKey(new Date()) ? "today" : ""} ${d === calendarDate ? "selected" : ""}" data-date="${d}" aria-pressed="${d === calendarDate}"><small>${esc(new Intl.DateTimeFormat("de-DE", { weekday: "short", timeZone: "UTC" }).format(new Date(d + "T12:00Z")))}</small><strong>${Number(d.slice(8))}</strong><div class="day-dots">${state.callbacks
          .filter(
            (c) => dateKey(new Date(c.start)) === d && c.status !== "cancelled",
          )
          .slice(0, 3)
          .map(() => '<span class="dot"></span>')
          .join("")}</div></button>`,
    )
    .join(
      "",
    )}</div><div class="legend"><span><i></i>Verfügbar</span><span><i class="provisional"></i>Vorläufige Anfrage</span><span><i class="confirmed"></i>Bestätigter Rückruf</span></div><div class="calendar-content"><div><div class="calendar-label"><h3>Freie Rückruffenster · ${esc(dayLabel(calendarDate + "T12:00Z"))}</h3><small>30-Minuten-Fenster</small></div><p class="small muted">Ein freies Fenster ist keine Reservierung. Anfragen werden bis zur Bestätigung vorläufig reserviert.</p><div id="availability" class="slots"><span class="muted small">Verfügbarkeit wird geprüft …</span></div><div class="actions" style="margin-top:18px"><button class="btn secondary compact" id="request-slot" disabled>Rückruf anfragen ${icon("plus")}</button></div></div><div><h3>Anfragen und Rückrufe</h3>${
    state.callbacks
      .filter((c) => dateKey(new Date(c.start)) === calendarDate)
      .map(bookingRow)
      .join("") ||
    '<p class="small muted">Für diesen Tag liegen noch keine Rückrufe vor.</p>'
  }<h3 style="margin-top:23px">Blockierte Zeiten</h3>${
    state.blocks
      .filter((b) => dateKey(new Date(b.start)) === calendarDate)
      .map(
        (b) =>
          `<div class="booking-row"><span class="tag grey">Blockiert</span><p>${esc(time(b.start))}–${esc(time(b.end))} · ${esc(b.reason)}</p><button class="btn ghost compact" data-delete-block="${esc(b.id)}">Blockierung entfernen</button></div>`,
      )
      .join("") || '<p class="small muted">Keine Sperrzeiten an diesem Tag.</p>'
  }</div></div></section>`;
}
function whatsappSetupView() {
  const whatsapp = state.whatsapp || {};
  const checks = [
    [state.service?.status === "active", "Telefonempfang für Ihren Betrieb aktiviert"],
    [whatsapp.linked, "Empfängernummer in WhatsApp bestätigt"],
    [whatsapp.optedIn, "Anrufhinweise ausdrücklich erlaubt"],
    [!!whatsapp.senderNumber, "WhatsApp-Absender vom Betreiber hinterlegt"],
    [whatsapp.webhookEnabled, "WhatsApp-Empfang vom Betreiber freigeschaltet"],
    [whatsapp.deliveryEnabled, "WhatsApp-Versand vom Betreiber freigeschaltet"],
    [whatsapp.templateConfigured && whatsapp.templateApproved, "Vorlage für Hinweise außerhalb des 24-Stunden-Fensters freigegeben"],
  ];
  return `<section class="card" id="whatsapp-setup"><h2>WhatsApp-Anrufhinweise einrichten</h2><p class="small muted">Nach einem echten Anruf erhalten Sie einen Hinweis mit Link zum geschützten Dashboard. Die Zusammenfassung lesen Sie dort. Demo-Anrufe versenden keine WhatsApp-Nachrichten.</p><form id="whatsapp-recipient-form"><label class="field">Ihre WhatsApp-Empfängernummer<input name="phone" type="tel" autocomplete="tel" required maxlength="20" placeholder="+4915112345678" value="${esc(whatsapp.recipient || state.business.phone)}"></label><p class="small muted">Mit Ländervorwahl eingeben. Ein Nummernwechsel erfordert eine neue Verknüpfung und Zustimmung. Ihre Kontonummer und Geschäftsnummer bleiben erhalten.</p><button class="btn secondary compact" type="submit">Empfängernummer speichern</button><p class="form-status" id="whatsapp-recipient-status" role="status"></p></form><hr class="divider"><ol class="small"><li>Empfängernummer speichern.</li><li>Verknüpfungscode vorbereiten und von dieser Nummer in WhatsApp an ${whatsapp.senderNumber ? `<strong>${esc(whatsapp.senderNumber)}</strong>` : "den vom Betreiber noch einzurichtenden Absender"} senden.</li><li>Danach in WhatsApp „Benachrichtigungen erlauben“ senden. „STOP“ beendet neue Hinweise.</li></ol><button class="btn secondary compact" id="link-whatsapp">Verknüpfungscode vorbereiten</button><div id="link-result"></div><hr class="divider"><h3>Verbindungsstatus</h3>${checks.map(([done, label]) => `<p class="small"><span class="tag ${done ? "green" : "amber"}">${done ? "Erledigt" : "Offen"}</span> ${esc(label)}</p>`).join("")}<p class="small muted">Diese Einstellungen bestätigen keine echte Zustellung. Fehlende Absender- und Versandfreigaben richtet Ihr Betreiber ein.</p></section>`;
}
function whatsappView() {
  return `${heading("Ihr Empfang. In Ihrer Tasche.", "Betriebswissen und Rückrufe dort verwalten, wo Sie ohnehin schreiben.")}<div class="whatsapp-layout"><div class="stack">${whatsappSetupView()}<div class="notice amber">Lokaler WhatsApp-Simulator. Dieses Eingabefeld versendet keine WhatsApp-Nachrichten. Echte Nachrichten senden Sie in WhatsApp an den bestätigten buerohelfer.ai-Sender.</div><section class="card chat-card"><div class="chat-head"><div class="brand-avatar" aria-hidden="true">BH</div><div><strong>buerohelfer.ai · Inhaberassistenz</strong><small>Getrennt von Kundengesprächen · Simulation</small></div></div><div class="chat-messages" id="chat-messages"><div class="bubble">Hallo! Hier verwalten Sie Ihren Betrieb. Ich lege Änderungen als Entwurf an und frage vor der Freigabe nach. Was möchten Sie ändern?<small>Lokaler Assistent</small></div>${state.messages.map((m) => `<div class="bubble ${m.direction === "owner" ? "out" : ""}">${esc(m.text)}<small>${m.source === "simulation" ? "Simulation" : "Inhaberassistenz"}</small></div>`).join("")}</div><form id="whatsapp-form" class="chat-input"><textarea name="text" rows="1" aria-label="Nachricht an die Inhaberassistenz" placeholder="z. B. Rückrufe" required maxlength="10000"></textarea><button class="btn" aria-label="Simulierte Nachricht senden" type="submit">${icon("send")}</button></form></section></div><div class="stack"><section class="card"><span class="eyebrow">Erst vorschlagen, dann freigeben</span><h2>Ein gemeinsamer Wissensstand</h2><p class="small muted">Änderungen erscheinen direkt als Entwurf im Betriebswissen. Der Empfang übernimmt sie erst nach Ihrer Freigabe.</p><p class="small">Probieren Sie diese Nachrichten im Simulator.</p><button class="command" data-command="Profil: Leistungen = Sanitär, Heizung und Wärmepumpen" style="width:100%;text-align:left">Profil: Leistungen = Sanitär, Heizung und Wärmepumpen</button><div class="actions"><button class="btn secondary compact" data-command="Rückrufe">Rückrufe</button><button class="btn secondary compact" data-command="Verfügbarkeit">Verfügbarkeit</button><button class="btn secondary compact" data-command="Freigeben ${state.profile.version}">Freigeben ${state.profile.version}</button></div><hr class="divider"><a class="btn ghost compact" href="#profile">Entwurf im Web prüfen ${icon("arrow")}</a></section><section class="card"><h2>Geplante Zustellungen</h2><p class="small muted">Der Status zeigt Anbieterannahme, Zustellung oder sichtbare Fehler. „Versendet“ ist keine Zustellbestätigung.</p>${deliveryRows()}</section></div></div>`;
}
const providers = {
  "telekom-mobile": {
    name: "Telekom · Mobilfunk",
    support: false,
    steps: [
      "Sichern Sie bisherige Regeln einschließlich Mailbox und Verzögerung.",
      "Folgen Sie den offiziellen Telekom-Steuercodes für „Nichtannahme“. Die Klingelzeit lässt sich in Fünferschritten einstellen. Wählen Sie 20 Sekunden und ausschließlich die separate KI-Zielnummer.",
      "Nutzen Sie die SIM Ihrer Geschäftsnummer. Bei mehreren SIM-Karten die richtige Leitung prüfen. Besetzt und nicht erreichbar nur bei gesondertem Wunsch ändern.",
    ],
    sources: [
      [
        "Telekom · Mobilfunk-Steuercodes",
        "https://www.telekom.de/hilfe/mobilfunk/telefonie-nachrichten/steuercodes",
      ],
    ],
  },
  "vodafone-mobile": {
    name: "Vodafone · Mobilfunk",
    support: false,
    steps: [
      "Für Samsung-Android beschreibt Vodafone den Weg Telefon-App → Dreipunktmenü → Einstellungen → Zusatzdienste → Rufumleitung. Vorher bestehende Regeln sichern.",
      "Wählen Sie „Keine Antwort“, gegebenenfalls zuvor „Sprachanrufe“. Tragen Sie die separate KI-Zielnummer im internationalen Format ein. Keine sofortige Weiterleitung wählen.",
      "Vodafone nennt 5 bis 30 Sekunden in Fünferschritten. Folgen Sie dem Zeitabschnitt der Quelle für 20 Sekunden. Für iPhone oder abweichende Menüs die Gerätehilfe oder den Support nutzen.",
    ],
    sources: [
      [
        "Vodafone · Android-Rufumleitung",
        "https://www.vodafone.de/featured/article/android-rufumleitung-einrichten-so-gehts-schritt-fuer-schritt-212377",
      ],
    ],
  },
  "telekom-landline": {
    name: "Telekom · Festnetz",
    support: false,
    steps: [
      "Für MagentaZuhause und Glasfaser beschreibt Telekom das Telefoniecenter. Melden Sie sich an, wählen Sie Ihre bestehende Geschäftsnummer und sichern Sie deren Regeln.",
      "Öffnen Sie Erreichbarkeit → Anrufweiterleitung. Die offizielle Anleitung nennt „nach 25 Sekunden“. Diese Ausnahme weicht vom Wunschwert 20 Sekunden ab.",
      "Tragen Sie die separate KI-Zielnummer ein. Wählen Sie weder „sofort“ noch die SprachBox als Ziel. Andere Anschlussprodukte und Zusatzbedingungen mit dem Support abstimmen.",
    ],
    sources: [
      [
        "Telekom · Anrufweiterleitung",
        "https://www.telekom.de/hilfe/internet-telefonie/telefonie/anrufweiterleitungen",
      ],
    ],
  },
  "o2-mobile": {
    name: "O2 · Mobilfunk",
    support: true,
    steps: [
      "Die O2-Mailbox-Seite verlinkt unter Anrufe sperren/zulassen auf Mein O2.",
      "Die Mailbox-Codes sind keine bestätigte Anleitung für ein externes KI-Ziel. Lassen Sie die bedingte Rufumleitung bei Nichtannahme zur separaten Zielnummer vom Support bestätigen.",
      "Fragen Sie nach ungefähr 20 Sekunden, Mailboxkonflikten und den tarifabhängigen Kosten.",
    ],
    sources: [
      [
        "O2 · Mailbox und Voicemail",
        "https://www.o2online.de/service/mailbox-voicemail/",
      ],
    ],
  },
  "vodafone-landline": {
    name: "Vodafone · Festnetz",
    support: true,
    sources: [
      ["Vodafone · Hilfe", "https://www.vodafone.de/privat/hilfe.html"],
    ],
  },
  "o2-landline": {
    name: "O2 · Festnetz",
    support: true,
    sources: [["O2 · Service", "https://www.o2online.de/service/"]],
  },
  fritz: {
    name: "FRITZ!Box",
    support: true,
    steps: [
      "Klären Sie mit Anbieter oder IT die netzseitige bedingte Rufumleitung bei Nichtannahme. Eine lokale FRITZ!Box-Weiterleitung ist kein bestätigter Ersatz.",
      "Für Gerätefragen wählen Sie im offiziellen FRITZ!-Support Ihr Modell. Die Einrichtung im Anbieternetz muss Ihr Anbieter bestätigen.",
    ],
    sources: [["FRITZ! · Produktsupport", "https://fritz.com/pages/service"]],
  },
  managed: {
    name: "Verwaltete Telefonanlage",
    support: true,
    steps: [
      "Geben Sie die Nachricht an Ihre Anlagenbetreuung. Nennen Sie den tatsächlichen Anbieter und die Geschäftsnummer.",
      "Rufgruppen, Geschäftszeiten und andere bestehende Regeln erhalten. Lassen Sie Verzögerung, Mailbox, Anklopfen, Kosten, Anrufernummer und Rückweg vor Einrichtung bestätigen.",
    ],
    sources: [],
  },
  other: {
    name: "Anderer Anbieter",
    support: true,
    steps: [
      "Ermitteln Sie Ihren tatsächlichen Anbieter anhand von Vertrag oder Rechnung. Nutzen Sie dessen offiziellen Supportkontakt.",
      "Bitten Sie um netzseitige bedingte Rufumleitung bei Nichtannahme. Fragen Sie nach ungefähr 20 Sekunden, Kosten und einer Anleitung zur Wiederherstellung.",
    ],
    sources: [],
  },
};
function forwardingView() {
  const f = state.forwarding,
    b = f.businessNumber,
    d = f.receptionistNumber;
  return `${heading("Ihre Nummer bleibt Ihre Nummer.", "Erst klingelt Ihr Telefon. Wenn Sie nicht rangehen, übernimmt Ihr Empfang.")}<div class="grid-2"><div class="stack"><section class="card"><span class="eyebrow">So kommen Anrufe bei Ihnen an</span><h2>Nach etwa 20 Sekunden übernehmen</h2><p class="small muted">Ihr Anbieter und Ihre Geschäftsnummer bleiben bestehen. Die Verzögerung hängt vom Anschluss ab. Telekom-Festnetz nennt beispielsweise 25 Sekunden.</p><div class="number-pair"><div class="number-box"><small>BESTEHENDE GESCHÄFTSNUMMER</small><strong>${esc(b || "Noch nicht hinterlegt")}</strong><p>Hier rufen Ihre Kunden an.</p></div>${icon("arrow")}<div class="number-box"><small>SEPARATES KI-WEITERLEITUNGSZIEL</small><strong>${esc(d || "Noch nicht zugewiesen")}</strong><p>Eigene, diesem Betrieb zugeordnete Nummer.</p></div></div><span class="tag amber">${f.checks?.acceptanceAt ? "Abnahme vom Betreiber dokumentiert" : "Rufumleitung nicht verifiziert"}</span><div class="notice amber" style="margin-top:17px">${!b || !d ? "Vor Einrichtung müssen zwei gültige, unterschiedliche und geprüfte Nummern vorliegen. Die Referenznummer wird diesem Betrieb nicht automatisch zugeteilt." : "Prüfen Sie die Zuordnung vor Einrichtung. Kopieren oder ein direkter Anruf beim KI-Ziel bestätigt keine Rufumleitung."}</div><button class="btn secondary compact" id="copy-destination" ${d ? "" : "disabled"} style="margin-top:17px">Zielnummer kopieren</button></section><section class="card"><h2>Ihr Anbieter, Ihr Anschluss</h2><p class="small muted">Aus der Referenz übernommen. Quellenprüfung dort vom 03.12.2026. Vor Einrichtung mit Ihrem Tarif und Gerät abgleichen.</p><label class="field">Anschluss wählen<select id="provider"><option value="">Bitte auswählen</option>${Object.entries(
    providers,
  )
    .map(([id, p]) => `<option value="${id}">${p.name}</option>`)
    .join(
      "",
    )}</select></label><div id="provider-guide" class="provider-guide"><p class="small muted">Wählen Sie Ihren Anschluss für die passende Anleitung.</p></div></section></div><div class="stack"><section class="card"><h2>Vorher klären. Nachher testen.</h2>${[
    [
      "Einstellungen sichern",
      "Mailbox, Nichtannahme, Verzögerung, besetzt, nicht erreichbar und Anklopfen dokumentieren. Eine Mailbox darf den Anruf nicht vor der KI übernehmen.",
    ],
    [
      "Kosten und Anrufernummer",
      "Tarifkosten zur konkreten Zielnummer einschließlich Ausland und Roaming klären. Die ursprüngliche Anrufernummer wird nicht immer übertragen.",
    ],
    [
      "Über die Geschäftsnummer testen",
      "Von einem anderen Telefon anrufen. Einmal normal abheben. Danach nicht abheben und Verzögerung, KI-Identität, Zusammenfassung und gewünschte Zusatzbedingungen prüfen.",
    ],
    [
      "Gezielt zurückstellen",
      "Nur betroffene Regeln anhand der Sicherung wiederherstellen. Keine pauschale Löschung aller Rufumleitungen. Ohne Sicherung den Support fragen.",
    ],
  ]
    .map(
      ([t, s], i) =>
        `<div class="step"><div class="step-num">${i + 1}</div><div><strong>${t}</strong><p>${s}</p></div></div>`,
    )
    .join(
      "",
    )}<div class="notice">Die App kann den Anrufweg derzeit nicht technisch prüfen. Eine Bestätigung setzt einen echten Test über Ihre Geschäftsnummer voraus.</div></section><section class="card"><h2>Nachricht an Anbieter oder IT</h2><p class="small muted">Erst mit hinterlegten Nummern verfügbar. Kopieren versendet nichts und ändert keinen Prüfstatus.</p><textarea id="support-message" class="support-message" readonly>${esc(b && d ? `Bitte für meine Geschäftsnummer ${b} netzseitige bedingte Rufumleitung bei Nichtannahme zur separaten KI-Zielnummer ${d} vorbereiten. Zuerst muss mein Telefon klingeln. Gewünscht sind etwa 20 Sekunden, soweit unterstützt. Tatsächliche Verzögerung bestätigen. Vorher Regeln, Mailbox und Anklopfen sichern. Besetzt und nicht erreichbar nicht gesondert beauftragt. Kosten einschließlich Ausland und Roaming sowie Anrufernummer klären. Andere Regeln erhalten. Rückweg anhand Sicherung dokumentieren. Danach Normalannahme, verzögerte Weiterleitung, KI-Identität und Zusammenfassung über Geschäftsnummer testen.` : "Noch nicht verfügbar. Hinterlegen und prüfen Sie zuerst Geschäftsnummer und separate KI-Zielnummer.")}</textarea><button class="btn secondary compact" id="copy-support" ${b && d ? "" : "disabled"} style="margin-top:13px">Nachricht kopieren</button></section></div></div>${forwardingRecordView()}`;
}
function forwardingRecordView() {
  const checks = state.forwarding?.checks;
  if (session?.user?.role !== "operator")
    return checks
      ? `<section class="card" style="margin-top:24px"><h2>Dokumentierter Anschluss</h2><p class="small muted">${checks.acceptanceAt ? "Der Betreiber hat die Abnahme dokumentiert." : "Eine Abnahme ist noch nicht dokumentiert."} ${checks.rollbackAt ? "Der Rückweg wurde dokumentiert getestet." : "Der Rückweg ist noch nicht als getestet dokumentiert."}</p><h3>Wiederherstellung</h3><p class="small prewrap">${esc(checks.previousSettings)}</p><h3>Vereinbarte Anleitung</h3><p class="small prewrap">${esc(checks.instructions)}</p></section>`
      : "";
  return `<section class="card" style="margin-top:24px"><h2>Anschluss und Rückweg dokumentieren</h2><p class="small muted">Dieser Vermerk ändert keine Anbietereinstellung. Abnahme und Rückweg erst nach dem tatsächlichen Test bestätigen.</p><form id="forwarding-record-form"><label class="field">Bisherige Einstellungen und Wiederherstellung<textarea name="previousSettings" required maxlength="4000">${esc(checks?.previousSettings || "")}</textarea></label><label class="field">Vereinbarte Einrichtung und Prüfergebnis<textarea name="instructions" required maxlength="4000">${esc(checks?.instructions || "")}</textarea></label><label class="check"><input type="checkbox" name="accepted" ${checks?.acceptanceAt ? "checked" : ""}>Annahme und Weiterleitung über die Geschäftsnummer erfolgreich geprüft</label><label class="check"><input type="checkbox" name="rollbackTested" ${checks?.rollbackAt ? "checked" : ""}>Bisherige Telefonbehandlung erfolgreich wiederhergestellt und geprüft</label><button class="btn secondary compact" type="submit">Anschlussvermerk speichern</button><p class="form-status" id="forwarding-record-status" role="status"></p></form></section>`;
}
function settingsView() {
  return `${heading("Alles an seinem Platz.", "Kontozugang, Verbindungen und die nächsten Schritte.")}<div class="grid-2"><section class="card"><h2>Ihr Betriebskonto</h2><div class="settings-row"><div><h3>Inhabernummer</h3><p>${esc(state.business.phone || session.user.phone)}</p></div><span class="tag ${state.business.phoneVerified ? "green" : "amber"}">${state.business.phoneVerified ? "Nummernzugriff bestätigt" : "Nummernzugriff noch unbestätigt"}</span></div><div class="settings-row"><div><h3>Geschützter Zugang</h3><p>Passwort und zeitlich begrenzte Sitzung.</p></div>${icon("shield")}</div><div class="settings-row"><div><h3>Wissensfreigabe</h3><p>Entwurf und freigegebener Stand getrennt.</p></div><span class="tag ${state.profile.approved ? "green" : "amber"}">${state.profile.approved ? "Freigegeben" : "Entwurf"}</span></div><p class="small muted">WhatsApp bestätigt den Nummernzugriff über einen einmaligen Code. Eine Anmeldung nur mit bekannter Telefonnummer ist ausgeschlossen.</p></section><section class="card"><h2>Verbindungen</h2>${integrationRows()}<div class="notice small">Eine Nummernzuordnung bestätigt keine Anbieter-Verbindung. Der Betreiber prüft Telefonie und Zustellungen gesondert.</div></section><section class="card"><h2>Was Ihr Empfang speichert</h2><p class="small muted">Betriebswissen, kurze Gesprächszusammenfassungen und Rückrufanfragen. Keine dauerhaften Gesprächsaufnahmen oder vollständigen Telefontranskripte.</p><p class="small muted">Kundendaten bleiben dem Betrieb zugeordnet. Inhaberassistenz und Anruferdialoge sind getrennt.</p><button class="btn secondary compact" id="assistant-preview">Gesprächsregeln ansehen ${icon("book")}</button></section><section class="card"><h2>Vor dem echten Anschluss</h2><p class="small muted">Benötigt werden eine zugeordnete KI-Zielnummer, stabile signaturgeprüfte Webhooks, ein offizieller WhatsApp-Sender, Einwilligungen und freigegebene Nachrichtenvorlagen. Ein externer Kalender ist optional.</p><a class="btn secondary compact" href="#forwarding">Rufumleitung vorbereiten ${icon("forward")}</a></section></div>`;
}
function modal(title, html) {
  const d = $("#modal");
  d.innerHTML = `<div class="modal-top"><h2>${title}</h2><button class="icon-btn" id="close-modal" aria-label="Dialog schließen">${icon("close")}</button></div>${html}`;
  $("#close-modal").onclick = () => d.close();
  d.showModal();
  return d;
}
function bindPage() {
  document
    .querySelectorAll("[data-reception]")
    .forEach((b) => (b.onclick = receptionModal));
  document.querySelectorAll("[data-call]").forEach(
    (b) =>
      (b.onclick = () => {
        const c = state.calls.find((c) => c.id === b.dataset.call);
        modal(
          "Gespräch im Überblick",
          `<span class="tag grey">${c.source === "browser_demo" ? "Browser-Demo" : c.simulated || c.source === "simulation" ? "Simulierter Anruf" : "Gespräch"}</span><h3 style="margin-top:20px">${esc(c.callerName || "Anrufer")}</h3><p class="small muted">${esc(dayLabel(c.createdAt))} · ${esc(time(c.createdAt))} Uhr</p><p class="prewrap">${esc(c.summary)}</p><hr class="divider"><p class="small muted">Keine Aufnahme gespeichert. Ein vorgemerkter Rückruf ist kein bestätigter Arbeitstermin.</p><a class="btn secondary" href="#calendar" id="go-calendar">Rückrufkalender öffnen</a>`,
        );
        $("#go-calendar").onclick = () => $("#modal").close();
      }),
  );
  document
    .querySelectorAll("[data-confirm]")
    .forEach(
      (b) => (b.onclick = () => callbackAction(b.dataset.confirm, "confirmed")),
    );
  document
    .querySelectorAll("[data-cancel]")
    .forEach(
      (b) => (b.onclick = () => callbackAction(b.dataset.cancel, "cancelled")),
    );
  if (page === "profile") bindProfile();
  if (page === "calendar") {
    loadAvailability();
    $("#prev-week").onclick = () => {
      weekOffset--;
      render();
    };
    $("#next-week").onclick = () => {
      weekOffset++;
      render();
    };
    $("#calendar-today").onclick = () => {
      calendarDate = dateKey(new Date());
      weekOffset = 0;
      selectedSlot = null;
      render();
    };
    document.querySelectorAll("[data-date]").forEach(
      (b) =>
        (b.onclick = () => {
          calendarDate = b.dataset.date;
          weekOffset = 0;
          selectedSlot = null;
          render();
        }),
    );
    $("#request-slot").onclick = () => callbackModal(selectedSlot);
    $("#new-block").onclick = blockModal;
    document.querySelectorAll("[data-delete-block]").forEach(
      (b) =>
        (b.onclick = async () => {
          try {
            await api(
              "/api/blocks/" + b.dataset.deleteBlock,
              undefined,
              "DELETE",
            );
            await refresh();
            toast("Blockierung entfernt.");
          } catch (e) {
            toast(e.message);
          }
        }),
    );
  }
  if (page === "whatsapp") bindWhatsapp();
  if (page === "forwarding") {
    $("#forwarding-record-form")?.addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        const values = Object.fromEntries(new FormData(event.target));
        await api(
          `/api/operator/businesses/${selectedBusiness}/forwarding`,
          {
            previousSettings: values.previousSettings,
            instructions: values.instructions,
            accepted: values.accepted === "on",
            rollbackTested: values.rollbackTested === "on",
          },
          "PUT",
        );
        await refresh();
        toast(
          "Anschlussvermerk gespeichert. Keine Anbietereinstellung geändert.",
        );
      } catch (error) {
        $("#forwarding-record-status").textContent = error.message;
      }
    });
    $("#provider").onchange = (e) => {
      const p = providers[e.target.value];
      $("#provider-guide").innerHTML = p
        ? `<h3>${p.name}</h3><span class="tag ${p.support ? "amber" : "green"}">${p.support ? "Nur Supportweg" : "Offizielle Anleitung"}</span><ol>${(p.steps || ["Kontaktieren Sie den Support Ihres konkreten Anschlusses. Lassen Sie sich netzseitige bedingte Rufumleitung bei Nichtannahme, Verzögerung und Wiederherstellung bestätigen.", "Sichern Sie Einstellungen, klären Sie Mailbox und Kosten. Verwenden Sie nur die geprüfte KI-Zielnummer."]).map((s) => `<li>${esc(s)}</li>`).join("")}</ol>${p.sources.map(([label, url]) => `<p><a href="${url}" target="_blank" rel="noopener noreferrer">${label} ↗</a></p>`).join("")}`
        : "";
    };
    $("#copy-destination").onclick = () =>
      copy(state.forwarding.receptionistNumber);
    $("#copy-support").onclick = () => copy($("#support-message").value);
  }
  if (page === "settings")
    $("#assistant-preview").onclick = async () => {
      try {
        const config = await api("/api/assistant");
        modal(
          "Gesprächsregeln",
          `<p class="small muted">Konfigurationsvorschau. Kein Anruf wird gestartet.</p><pre class="prewrap">${esc(JSON.stringify(config, null, 2))}</pre>`,
        );
      } catch (e) {
        toast(e.message);
      }
    };
}
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Kopiert. Nichts versendet oder verifiziert.");
  } catch {
    modal(
      "Manuell kopieren",
      `<textarea class="support-message">${esc(text)}</textarea>`,
    );
    $("textarea", $("#modal")).select();
  }
}
function callbackAction(id, status) {
  modal(
    status === "confirmed" ? "Rückruf bestätigen?" : "Rückruf stornieren?",
    `<p class="small">${status === "confirmed" ? "Sie bestätigen nur den Rückruf. Ein Arbeitstermin oder eine Auftragsdauer wird nicht zugesagt." : "Die Reservierung wird aufgehoben. Es wird keine externe Nachricht verschickt."}</p><button class="btn" id="apply-callback">${status === "confirmed" ? "Rückruf verbindlich bestätigen" : "Rückruf stornieren"}</button>`,
  );
  $("#apply-callback").onclick = async () => {
    try {
      await api("/api/callbacks/" + id, { status }, "PATCH");
      $("#modal").close();
      await refresh();
      toast(
        status === "confirmed" ? "Rückruf bestätigt." : "Rückruf storniert.",
      );
    } catch (e) {
      toast(e.message);
    }
  };
}
function bindProfile() {
  document.querySelectorAll("[data-profile-tab]").forEach(
    (b) =>
      (b.onclick = () => {
        clearAudio();
        profileTab = b.dataset.profileTab;
        render();
      }),
  );
  $("#approve-check").onchange = (e) =>
    ($("#approve-profile").disabled = !e.target.checked);
  $("#example-profile").onclick = () => {
    if (profileTab !== "form") {
      clearAudio();
      profileTab = "form";
      render();
    }
    for (const [k, v] of Object.entries(example)) {
      const el = $(`[name="${k}"]`);
      if (el) el.value = v;
    }
    $("[name=calendarStart]").value = example.calendarHours.start;
    $("[name=calendarEnd]").value = example.calendarHours.end;
    document.querySelectorAll("[name=calendarDay]").forEach((input) => {
      input.checked = example.calendarHours.days.includes(Number(input.value));
    });
    $("#approve-check").checked = false;
    $("#approve-profile").disabled = true;
    $("#profile-status").textContent = "Beispieldaten noch nicht gespeichert.";
    toast("Fiktive Beispieldaten geladen. Bitte prüfen und speichern.");
  };
  $("#profile-form")?.addEventListener("input", () => {
    $("#approve-check").checked = false;
    $("#approve-profile").disabled = true;
    $("#profile-status").textContent =
      "Es gibt ungespeicherte Eingaben. Speichern Sie zuerst den Entwurf.";
  });
  $("#profile-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const patch = Object.fromEntries(
      Object.keys(fields)
        .filter((k) => k in f)
        .map((k) => [k, f[k]]),
    );
    patch.calendarHours = {
      days: new FormData(e.target).getAll("calendarDay").map(Number),
      start: f.calendarStart,
      end: f.calendarEnd,
    };
    try {
      await api(
        "/api/profile",
        { version: state.profile.version, patch },
        "PATCH",
      );
      await refresh();
      toast("Entwurf gespeichert. Bitte prüfen und freigeben.");
    } catch (error) {
      $("#save-status").textContent = error.message;
    }
  });
  $("#approve-profile").onclick = async () => {
    try {
      await api("/api/profile/approve", { version: state.profile.version });
      await refresh();
      toast(
        "Betriebswissen freigegeben. Der lokale Empfang nutzt diesen Stand.",
      );
    } catch (error) {
      $("#profile-status").textContent = error.message;
    }
  };
  $("#extract-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const r = await api("/api/profile/extract", {
        text: new FormData(e.target).get("text"),
        source: "web",
        ...($("#ai-consent")?.checked
          ? { mode: "ai", consent: true, version: state.profile.version }
          : {}),
      });
      profileTab = "form";
      await refresh();
      if (
        r.unparsed?.length ||
        r.questions?.length ||
        r.contradictions?.length
      ) {
        modal(
          "Diese Angaben bitte zuordnen",
          `<p class="small muted">Bitte klären Sie die folgenden Angaben. Widersprüche werden nicht automatisch freigegeben. Ergänzen oder korrigieren Sie das Formular.</p><p class="prewrap">${esc([...(r.unparsed || []), ...(r.questions || []), ...(r.contradictions || [])].join("\n"))}</p>`,
        );
      }
      toast(
        (r.mode === "vapi_ai"
          ? "KI-Auswertung abgeschlossen. "
          : "Regelbasierte Auswertung abgeschlossen. ") +
          (r.applied === false
            ? "Keine Änderungen übernommen."
            : "Bitte alle Felder prüfen."),
      );
    } catch (error) {
      $("#extract-status").textContent = error.message;
    }
  });
  if (profileTab === "voice") {
    $("#record").onclick = recordToggle;
    $("#audio-consent").onchange = () =>
      ($("#transcribe").disabled =
        !recordedBlob || !$("#audio-consent").checked);
    $("#transcribe").onclick = transcribe;
  }
}
function clearAudio() {
  audioGeneration++;
  stopRecording();
  recordedBlob = null;
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = null;
  recorder = null;
  stream = null;
}
function stopRecording() {
  if (recorder?.state === "recording") recorder.stop();
  stream?.getTracks().forEach((t) => t.stop());
  clearTimeout(recordToggle.timer);
}
async function recordToggle() {
  let generation = audioGeneration;
  if (recorder?.state === "recording") {
    stopRecording();
    return;
  }
  try {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
      throw Error(
        "Dieser Browser unterstützt keine Aufnahme. Verwenden Sie das Textfeld.",
      );
    clearAudio();
    generation = audioGeneration;
    const capturedStream = await navigator.mediaDevices.getUserMedia({
      audio: true,
    });
    if (generation !== audioGeneration) {
      capturedStream.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = capturedStream;
    const capture = new MediaRecorder(capturedStream);
    recorder = capture;
    const chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    recorder.onstop = () => {
      capturedStream.getTracks().forEach((t) => t.stop());
      if (generation !== audioGeneration) return;
      recordedBlob = new Blob(chunks, { type: capture.mimeType });
      if (!$("#audio-preview")) return;
      $("#audio-preview").innerHTML =
        '<audio controls aria-label="Ihre aufgenommene Sprachnotiz"></audio>';
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      audioUrl = URL.createObjectURL(recordedBlob);
      $("audio").src = audioUrl;
      $("#record").classList.remove("recording");
      $("#record-label").textContent =
        "Aufnahme bereit. Anhören und freigeben.";
      $("#record").setAttribute("aria-label", "Neue Sprachnotiz aufnehmen");
      $("#transcribe").disabled = !$("#audio-consent").checked;
    };
    recorder.start();
    $("#record").classList.add("recording");
    $("#record-label").textContent =
      "Aufnahme läuft. Zum Beenden erneut tippen.";
    $("#record").setAttribute("aria-label", "Aufnahme beenden");
    recordToggle.timer = setTimeout(stopRecording, 120000);
  } catch (error) {
    if (generation === audioGeneration && $("#audio-status"))
      $("#audio-status").textContent = error.message;
  }
}
async function transcribe() {
  const generation = audioGeneration;
  if (!recordedBlob || !$("#audio-consent").checked) return;
  $("#transcribe").disabled = true;
  $("#audio-status").textContent = "Aufnahme wird transkribiert …";
  try {
    const r = await fetch(businessPath("/api/voice/transcribe"), {
      method: "POST",
      headers: {
        "Content-Type": recordedBlob.type,
        "X-CSRF-Token": session.csrfToken,
        "X-Audio-Consent": "true",
      },
      body: recordedBlob,
    });
    const d = await r.json();
    if (generation !== audioGeneration) return;
    if (!r.ok) throw Error(d.error);
    modal(
      "Transkription prüfen",
      `<p class="small muted">Korrigieren Sie den Text, bevor daraus ein Betriebsentwurf entsteht.</p><textarea id="transcription-text" style="min-height:200px">${esc(d.text)}</textarea><label class="check"><input id="audio-ai-consent" type="checkbox">Ich willige ein, die korrigierte Transkription und den Profilentwurf zur KI-Auswertung an Vapi zu übertragen. Ohne Zustimmung bleibt die Auswertung lokal.</label><button class="btn" id="extract-audio" style="margin-top:15px">Als Entwurf übernehmen</button>`,
    );
    $("#extract-audio").onclick = async () => {
      try {
        const extracted = await api("/api/profile/extract", {
          text: $("#transcription-text").value,
          source: "web",
          ...($("#audio-ai-consent")?.checked
            ? { mode: "ai", consent: true, version: state.profile.version }
            : {}),
        });
        $("#modal").close();
        clearAudio();
        profileTab = "form";
        await refresh();
        if (
          extracted.unparsed?.length ||
          extracted.questions?.length ||
          extracted.contradictions?.length
        )
          modal(
            "Transkription bitte ergänzen",
            `<p class="small muted">${extracted.applied === false ? "Keine Änderungen übernommen." : "Entwurf gespeichert. Bitte prüfen."}</p><p class="prewrap">${esc([...(extracted.unparsed || []), ...(extracted.questions || []), ...(extracted.contradictions || [])].join("\n"))}</p>`,
          );
        toast(
          extracted.applied === false
            ? "Keine Änderungen übernommen. Bitte Rückfragen klären."
            : "Transkription als Entwurf übernommen. Bitte prüfen.",
        );
      } catch (e) {
        toast(e.message);
      }
    };
    $("#audio-status").textContent = "Transkription empfangen.";
  } catch (e) {
    if (generation === audioGeneration && $("#audio-status"))
      $("#audio-status").textContent = e.message;
  } finally {
    if (generation === audioGeneration && $("#transcribe"))
      $("#transcribe").disabled = false;
  }
}
async function loadAvailability(root = document, date = calendarDate) {
  const target = $("#availability", root);
  if (!target) return;
  try {
    const d = await api("/api/availability?date=" + date);
    slots = d.slots;
    target.innerHTML = slots.length
      ? slots
          .map(
            (s, i) =>
              `<button class="slot" data-slot="${i}" type="button">${esc(time(s.start))}</button>`,
          )
          .join("")
      : '<p class="small muted" style="grid-column:1/-1">Keine freien Rückruffenster. Prüfen Sie Rückrufzeiten, Sperrzeiten und Datum.</p>';
    target.querySelectorAll("[data-slot]").forEach(
      (b) =>
        (b.onclick = () => {
          target
            .querySelectorAll(".slot")
            .forEach((x) => x.classList.remove("selected"));
          b.classList.add("selected");
          selectedSlot = slots[Number(b.dataset.slot)];
          const request = $("#request-slot");
          if (request) request.disabled = false;
        }),
    );
  } catch (e) {
    target.innerHTML = `<p class="small muted">${esc(e.message)}</p>`;
  }
}
function callerFields() {
  return '<label class="field">Name des Anrufers<input name="callerName" placeholder="z. B. Anna Muster" required maxlength="120"></label><label class="field">Rückrufnummer<input name="callerPhone" type="tel" placeholder="+491701234567" required></label>';
}
function callbackModal(slot) {
  if (!slot) return;
  modal(
    "Rückruf vorläufig anfragen",
    `<p class="small muted">${esc(dayLabel(slot.start))}, ${esc(time(slot.start))}–${esc(time(slot.end))} Uhr. Erst Ihre Bestätigung macht daraus einen Rückruftermin.</p><form id="callback-form">${callerFields()}<label class="field">Anliegen<textarea name="reason" required></textarea></label><button class="btn" type="submit">Vorläufig reservieren</button><p id="callback-error" class="form-status" role="status"></p></form>`,
  );
  const idempotencyKey = key();
  $("#callback-form").onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api("/api/callbacks", {
        ...Object.fromEntries(new FormData(e.target)),
        ...slot,
        idempotencyKey,
      });
      $("#modal").close();
      selectedSlot = null;
      await refresh();
      toast("Rückruf vorläufig angefragt. Noch kein bestätigter Termin.");
    } catch (e) {
      $("#callback-error").textContent = e.message;
    }
  };
}
function localToISO(date, t) {
  const desired = new Date(date + "T" + t + ":00Z");
  let guess = desired;
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", {
        timeZone: tz(),
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
        .formatToParts(guess)
        .map((x) => [x.type, x.value]),
    );
    const shown = new Date(
      `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`,
    );
    guess = new Date(guess.getTime() + desired.getTime() - shown.getTime());
  }
  return guess.toISOString();
}
function blockModal() {
  modal(
    "Zeit im Kalender blockieren",
    `<p class="small muted">Sperrzeiten gelten im internen Kalender und verhindern neue Rückrufanfragen. Zeitzone ${esc(tz())}.</p><form id="block-form"><label class="field">Datum<input type="date" name="date" value="${calendarDate}" required></label><div class="form-grid"><label class="field">Von<input name="from" type="time" value="12:00" required></label><label class="field">Bis<input name="to" type="time" value="13:00" required></label></div><label class="field">Grund<input name="reason" placeholder="z. B. Baustellentermin" required></label><button type="submit" class="btn">Zeit blockieren</button><p class="form-status" id="block-error" role="status"></p></form>`,
  );
  $("#block-form").onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    try {
      await api("/api/blocks", {
        start: localToISO(v.date, v.from),
        end: localToISO(v.date, v.to),
        reason: v.reason,
      });
      $("#modal").close();
      await refresh();
      toast("Zeit blockiert.");
    } catch (e) {
      $("#block-error").textContent = e.message;
    }
  };
}
async function receptionModal() {
  if (!state.profile.approved) {
    toast("Bitte zuerst Betriebswissen speichern und freigeben.");
    navigate("profile");
    return;
  }
  const voicePath = businessPath("/api/demo/voice");
  const dialog = modal(
    "Demo-Anruf",
    `<p class="small muted">Sprechen Sie mit dem KI-Empfang von ${esc(state.business.name)} über Ihr Mikrofon und Ihre Lautsprecher. Er nutzt das freigegebene Betriebswissen und dieselben Gesprächsregeln wie am Telefon.</p><div class="notice small">Browser-Gespräch · keine Telefonnummer wird gewählt und keine WhatsApp-Nachricht versendet. Ausdrücklich gewünschte Rückrufe werden als vorläufige Demo-Anfragen gespeichert.</div><p id="demo-voice-status" class="form-status" role="status" aria-live="polite" data-state="connecting"></p><div class="actions"><button class="btn" id="demo-voice-end">Gespräch beenden</button><button class="btn secondary" id="demo-voice-retry" hidden>Erneut versuchen</button></div><details style="margin-top:24px"><summary>Weitere Testmöglichkeiten</summary><p class="small muted">Die Textsimulation prüft Formularabläufe ohne Sprachverbindung.</p><button class="btn ghost compact" id="demo-text-simulation">Textsimulation öffnen</button></details>`,
  );
  const status = $("#demo-voice-status");
  const end = $("#demo-voice-end");
  const retry = $("#demo-voice-retry");
  const post = async (path, body = {}) => {
    const token = clerk?.session ? await clerk.session.getToken() : null;
    const response = await fetch(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(session?.csrfToken ? { "X-CSRF-Token": session.csrfToken } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Das Gespräch konnte nicht gestartet werden.");
    return result;
  };
  let voice;
  const start = () => {
    retry.hidden = true;
    end.hidden = false;
    voice = startBrowserVoice({
      createSession: () => post(voicePath),
      endSession: (id) => post(`${voicePath}/end`, { id }),
      onState: (phase, message) => {
        status.dataset.state = phase;
        status.textContent = message;
        end.hidden = phase === "ended" || phase === "error";
        retry.hidden = !end.hidden;
      },
    });
  };
  end.onclick = () => voice.stop();
  retry.onclick = start;
  dialog.addEventListener("close", () => voice.stop(), { once: true });
  dialog.addEventListener("cancel", () => voice.stop(), { once: true });
  $("#demo-text-simulation").onclick = () => {
    voice.stop();
    dialog.close();
    receptionSimulationModal();
  };
  start();
}
async function receptionSimulationModal() {
  if (!state.profile.approved) {
    toast("Bitte zuerst Betriebswissen speichern und freigeben.");
    navigate("profile");
    return;
  }
  selectedSlot = null;
  modal(
    "Empfang als Text simulieren",
    `<div class="notice small">Textsimulation · keine Telefonverbindung und keine WhatsApp-Nachricht. Der Empfang liest nur Ihren freigegebenen Wissensstand.</div><form id="reception-form" style="margin-top:20px">${callerFields()}<label class="field">Was möchte der Anrufer?<textarea name="question" placeholder="Welche Leistungen bieten Sie an? Ich hätte gern einen Rückruf." required></textarea></label><label class="field">Optionales Rückrufdatum<input id="reception-date" type="date" value="${calendarDate}"></label><div class="slots" id="availability"></div><p class="small muted">Optional ein freies Fenster auswählen. Der Rückruf bleibt vorläufig.</p><button class="btn" type="submit">Empfang simulieren ${icon("phone")}</button><div id="reception-result" class="form-status" role="status"></div></form>`,
  );
  loadAvailability($("#modal"));
  $("#reception-date").onchange = (e) => {
    selectedSlot = null;
    loadAvailability($("#modal"), e.target.value);
  };
  const idempotencyKey = key();
  $("#reception-form").onsubmit = async (e) => {
    e.preventDefault();
    const b = $("button[type=submit]", e.target);
    b.disabled = true;
    try {
      const r = await api("/api/demo/reception", {
        ...Object.fromEntries(new FormData(e.target)),
        ...(selectedSlot || {}),
        idempotencyKey,
      });
      state = await api("/api/state");
      $("#reception-result").innerHTML =
        `<hr class="divider"><strong>Antwort des Empfangs</strong><p class="prewrap">${esc(r.answer)}</p><strong>Gespeicherte Zusammenfassung</strong><p>${esc(r.call?.summary)}</p><div class="notice small">WhatsApp-Vorschau: Eine neue Anrufnotiz liegt im geschützten Dashboard bereit. Bei echten Anrufen enthält der Hinweis einen Link zur Gesprächsübersicht. Diese Demo versendet nichts.</div><p>${r.callback ? "Rückruf vorläufig reserviert. Noch nicht bestätigt." : "Kein Rückruffenster reserviert."}</p><button class="btn secondary compact" id="finish-reception" type="button">Gesprächsübersicht öffnen</button>`;
      $("#finish-reception").onclick = () => {
        $("#modal").close();
        navigate("calls");
      };
      b.textContent = "Simulation gespeichert";
    } catch (e) {
      $("#reception-result").textContent = e.message;
      b.disabled = false;
    }
  };
}
function bindWhatsapp() {
  const chat = $("#chat-messages");
  chat.scrollTop = chat.scrollHeight;
  $("#whatsapp-form").onsubmit = async (e) => {
    e.preventDefault();
    const text = new FormData(e.target).get("text");
    const b = $("button", e.target);
    b.disabled = true;
    try {
      await api("/api/demo/whatsapp", { text, idempotencyKey: key() });
      await refresh();
    } catch (e) {
      toast(e.message);
      b.disabled = false;
    }
  };
  document.querySelectorAll("[data-command]").forEach(
    (b) =>
      (b.onclick = () => {
        $("#whatsapp-form textarea").value = b.dataset.command;
        $("#whatsapp-form textarea").focus();
      }),
  );
  $("#whatsapp-recipient-form").onsubmit = async (event) => {
    event.preventDefault();
    const button = $("button[type=submit]", event.target);
    button.disabled = true;
    try {
      await api("/api/whatsapp/recipient", Object.fromEntries(new FormData(event.target)));
      await refresh();
      $("#whatsapp-recipient-status").textContent = "Empfängernummer gespeichert. Der Verbindungsstatus steht unten.";
    } catch (error) {
      $("#whatsapp-recipient-status").textContent = error.message;
      button.disabled = false;
    }
  };
  $("#link-whatsapp").onclick = async () => {
    try {
      const r = await api("/api/whatsapp/link", {});
      $("#link-result").innerHTML =
        `<div class="copy-code">Verbinden ${esc(r.code)}</div><p class="small muted">Von ${esc(r.recipient)} an ${r.senderNumber ? esc(r.senderNumber) : "den noch vom Betreiber einzurichtenden WhatsApp-Absender"} senden. Gültig bis ${esc(time(r.expiresAt))}. ${r.senderNumber ? "" : "Die Verbindung ist erst nach Einrichtung des Absenders möglich."} Danach „Benachrichtigungen erlauben“ in WhatsApp senden. Nicht an Kunden weitergeben.</p>`;
    } catch (e) {
      toast(e.message);
    }
  };
}
window.addEventListener("beforeunload", stopRecording);
init();

function deliveryRows() {
  const names = {
    summary: "Anrufzusammenfassung",
    whatsapp_reply: "Antwort an den Inhaber",
    provider_cleanup: "Bereinigung beim Telefonanbieter",
    chat_cleanup: "Bereinigung des KI-Erfassungsgesprächs",
  };
  return state.outbox?.length
    ? state.outbox
        .slice(0, 6)
        .map(
          (item) =>
            `<div class="booking-row"><span class="tag ${["failed", "undelivered"].includes(item.state) ? "amber" : "grey"}">${esc({ blocked: "Gesperrt", pending: "Ausstehend", retry: "Wiederholung geplant", sending: "Wird übertragen", uncertain: "Annahme unklar", accepted: "Vom Anbieter angenommen", provider_accepted: "Vom Anbieter angenommen", suppressed: "Unterdrückt", queued: "Beim Anbieter eingereiht", sent: "Versendet", delivered: "Zugestellt", read: "Gelesen", failed: "Fehlgeschlagen", undelivered: "Nicht zugestellt" }[item.state] || "Offen")}</span><h3>${esc(names[item.kind] || "Zustellauftrag")}</h3><p>${esc(item.detail)}</p></div>`,
        )
        .join("")
    : '<p class="small muted">Noch keine Zustellaufträge.</p>';
}
