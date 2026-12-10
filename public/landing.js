import { icon, demoBookingUrl } from "./ui.js";

export const legalLinks = '<nav class="legal-links" aria-label="Rechtliches"><a href="/impressum">Impressum</a><a href="/datenschutz">Datenschutz</a><a href="/agb">AGB</a></nav>';

export function landingPage({ publicOnly = false } = {}) {
  return `<div class="landing-page approved-landing">
<header class="option-nav"><a class="brand option-brand" href="#content" aria-label="buerohelfer.ai Startseite">buerohelfer.ai</a><nav aria-label="Hauptnavigation"><a href="#so-funktionierts">So funktioniert’s</a><a href="#vorteile">Vorteile</a><a href="#fragen">Häufige Fragen</a></nav><a class="option-login" href="/login">Anmelden <span aria-hidden="true">↗</span></a></header>
<main id="content"><section class="option-hero landing-hero">
      <div class="option-copy">
        <p class="option-kicker">Weniger Unterbrechung. Mehr Handwerk.</p>
        <h1>Ein Anruf kommt.<br><em>Der Kopf bleibt frei.</em></h1>
        <p class="option-intro">buerohelfer.ai hört zu, klärt das Anliegen und schickt einen Hinweis in Ihr WhatsApp. Die Anrufnotiz finden Sie im geschützten Dashboard.</p>
        <a class="option-cta" href="${demoBookingUrl}" target="_blank" rel="noopener noreferrer">Demo vereinbaren <span aria-hidden="true">↗</span></a>
      </div>
      <div class="option-visual" aria-label="Beispiel: vom Anruf zum WhatsApp-Hinweis">
        <article class="call-step"><div class="option-call"><span class="call-symbol brand-avatar" aria-hidden="true">BH</span><div><strong>Lisa Bergmann ruft an</strong><small>buerohelfer.ai nimmt entgegen</small></div><span class="call-dot"></span></div><p>Sie arbeiten weiter.<br>Ihr Empfang hört zu.</p></article>
        <div class="process-step" aria-hidden="true"><span class="option-burst"></span><div class="option-bubble"><div class="option-wave"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div></div></div>
        <article class="result-step"><div class="phone-slot"><div class="whatsapp-card">
          <div class="iphone-screen"><div class="iphone-status"><span>9:41</span><span class="iphone-island"></span><span>▮▮▮ ▰</span></div>
          <div class="wa-header"><span class="wa-back">${icon("left")}</span><span class="wa-avatar brand-avatar" aria-hidden="true">BH</span><div><strong>buerohelfer.ai</strong><small>WhatsApp · Beispiel</small></div><span class="wa-phone">${icon("phone")}</span></div>
          <div class="wa-conversation"><span class="wa-day">Heute</span><div class="wa-message wa-incoming"><p class="wa-message-title">📞 <strong>Neue Anrufnotiz</strong></p><p>👤 <strong>Lisa Bergmann meldet:</strong></p><p>🔧 Seit heute Morgen bleibt die Heizung im Wohnzimmer kalt, obwohl das Thermostat aufgedreht ist. Die anderen Räume werden wie gewohnt warm.</p><p>↩️ Rückruf gewünscht, um das weitere Vorgehen zu klären.</p><p>📱 <a class="example-number" href="tel:+4915100000000" aria-label="Lisa Bergmann zurückrufen"><strong>0151 00000000</strong></a></p><p>🔗 <a class="example-number" href="/login">Mehr Details im Dashboard</a><span class="wa-time-space"></span></p><span class="wa-time">10:42</span></div></div>
          <div class="wa-compose"><span class="wa-plus">＋</span><span class="wa-input">Nachricht</span><span class="wa-mic">${icon("mic")}</span></div><div class="iphone-home"><span></span></div></div>
        </div></div><p class="result-caption">Ein Anruf. Ein Hinweis in Ihrem WhatsApp.</p></article>
      </div>
</section>
<section class="benefits" id="vorteile"><div><span>01 / Erreichbar bleiben</span><h2>Ein offenes Ohr.<br>Auch wenn Sie anpacken.</h2></div><div><span>02 / Klarheit bekommen</span><h2>Das Anliegen geklärt.<br>Der Rückruf vorbereitet.</h2></div><div><span>03 / In Ruhe weiterarbeiten</span><h2>Ein Hinweis.<br>Direkt in Ihrem WhatsApp.</h2></div></section>
<section class="workshop-depth" aria-labelledby="workshop-heading">
  <img class="workshop-image" src="/workshop-depth.webp" alt="Hände beim Hobeln eines Holzbretts in einer sonnigen Werkstatt" width="1536" height="1024" loading="lazy" decoding="async">
  <div class="workshop-shade"></div>
  <div class="workshop-copy"><span class="eyebrow">Mehr Zeit fürs Handwerk</span><h2 id="workshop-heading">Sie haben die Hände voll.<br>Ihr Empfang kümmert sich.</h2><p>Bleiben Sie bei Ihrer Arbeit. Ihr nächster Anruf ist in guten Händen.</p></div>
  <span class="workshop-caption">Ein guter Empfang. Ein freier Kopf.</span>
</section>
<section class="landing-workflow" id="so-funktionierts" aria-labelledby="workflow-heading">
  <div class="workflow-heading"><span class="eyebrow">So funktioniert’s</span><h2 id="workflow-heading">Sie arbeiten.<br>Ihr Empfang kümmert sich.</h2><p>Vom ersten Einrichten bis zum nächsten Rückruf. So unterstützt buerohelfer.ai Ihren Betrieb im Alltag.</p></div>
  <ol class="workflow-cards">
    <li class="workflow-card"><div class="workflow-step-label"><span>1</span> Einmal gemeinsam einrichten</div>
      <div class="workflow-demo workflow-profile" aria-hidden="true"><div class="workflow-sheet"><span class="workflow-mini-label">Ihr Betriebsprofil</span><div>${icon("check")} Leistungen &amp; Einsatzgebiet</div><div>${icon("check")} Öffnungszeiten &amp; Regeln</div><div>${icon("check")} Von Ihnen freigegeben</div></div><span class="workflow-stamp">${icon("check")} Bereit für den ersten Anruf</span></div>
      <h3>Sie geben den Rahmen vor.</h3><p>Wir stimmen Leistungen, Zeiten und Antworten mit Ihnen ab. Sie prüfen und geben Ihr Betriebsprofil frei. Anschließend richten wir den Empfang ein und klären die Rufumleitung Ihrer bestehenden Nummer.</p>
    </li>
    <li class="workflow-card"><div class="workflow-step-label"><span>2</span> Wenn ein Kunde anruft</div>
      <div class="workflow-demo workflow-call" aria-hidden="true"><span class="workflow-call-icon">${icon("phone")}</span><div class="workflow-call-wave"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="workflow-dialogue"><span>Beispielgespräch</span><p>„Meine Heizung wird nicht warm.“</p><p>„Wie kann der Betrieb Sie zurückrufen?“</p></div></div>
      <h3>Ihr Empfang hört zu.</h3><p>buerohelfer.ai stellt sich als KI vor, fragt nach dem Anliegen und beantwortet Fragen mit Ihren freigegebenen Angaben. Wünscht der Kunde einen Rückruf, erfasst der Empfang die nötigen Informationen.</p>
    </li>
    <li class="workflow-card"><div class="workflow-step-label"><span>3</span> Wenn Sie wieder Zeit haben</div>
      <div class="workflow-demo workflow-result" aria-hidden="true"><div class="workflow-notification">${icon("chat")}<div><strong>Neue Anrufnotiz</strong><span>Ein Hinweis in Ihrem WhatsApp</span></div><span class="workflow-notification-dot"></span></div><div class="workflow-note"><span class="workflow-mini-label">Geschütztes Dashboard · Beispiel</span><strong>Heizung wird nicht warm</strong><span>Anliegen erfasst · Rückruf gewünscht</span><div>${icon("phone")} Rückruf vorbereiten</div></div></div>
      <h3>Sie entscheiden, wie es weitergeht.</h3><p>Sie erhalten einen Hinweis in Ihrem WhatsApp. Die Anrufnotiz mit Anliegen und Rückrufwunsch lesen Sie nach der Anmeldung im geschützten Dashboard. Sie bestätigen den Rückruf und klären den Auftrag persönlich.</p>
    </li>
  </ol>
  <p class="workflow-footnote">Gut zu wissen: Ein erfasster Rückrufwunsch ist vorläufig. Verbindliche Arbeitstermine und Angebote bleiben bei Ihnen.</p>
</section>
<section class="landing-faq" id="fragen" aria-labelledby="faq-heading">
  <div class="faq-copy"><span class="eyebrow">Fragen aus dem Handwerksalltag</span><h2 id="faq-heading">Noch eine Frage?</h2><p>Das sollten Sie wissen, bevor Ihr neuer Empfang den ersten Anruf annimmt.</p><a class="faq-demo-link" href="${demoBookingUrl}" target="_blank" rel="noopener noreferrer">Im Gespräch klären ${icon("arrow")}</a></div>
  <div class="faq-items">
    <details><summary>Kann ich meine bisherige Telefonnummer behalten?</summary><p>Die Einrichtung ist mit einer Rufumleitung Ihrer bestehenden Nummer vorgesehen. Gemeinsam klären wir, wie das mit Ihrem Telefonanbieter funktioniert. Mögliche Gebühren für die Rufumleitung hängen von Ihrem Tarif ab.</p></details>
    <details><summary>Wann nimmt buerohelfer.ai meine Anrufe an?</summary><p>Das hängt von Ihrer Rufumleitung ab. Bei der Einrichtung klären wir, wann Ihr Empfang übernehmen soll, etwa wenn Sie nicht abheben können. Die passenden Einstellungen stimmen wir mit Ihnen und den Möglichkeiten Ihres Telefonanschlusses ab.</p></details>
    <details><summary>Was weiß der Empfang über meinen Betrieb?</summary><p>Er nutzt die Angaben, die Sie für Ihren Betrieb prüfen und freigeben. Dazu gehören zum Beispiel Ihre Leistungen, Öffnungszeiten und Ihr Einsatzgebiet. Auch Regeln für unbekannte Fragen und dringende Anliegen legen Sie im Betriebsprofil fest.</p></details>
    <details><summary>Was passiert, wenn der Empfang eine Antwort nicht kennt?</summary><p>Für unbekannte Fragen nutzt er Ihre freigegebene Regel. Wenn der Anrufer einen Rückruf wünscht, nimmt er Name, Rückrufnummer und Anliegen auf. Preise oder Zusagen soll er nicht erfinden. Offene Fragen klären Sie persönlich.</p></details>
    <details><summary>Vergibt die KI Termine oder macht sie Preiszusagen?</summary><p>Sie kann einen gewünschten Rückruf vorläufig aufnehmen. Erst Ihr Betrieb bestätigt ihn. Verbindliche Arbeitstermine, Angebote und Auftragszusagen bleiben bei Ihnen. Der Empfang soll keine Preise oder Arbeitsdauer erfinden.</p></details>
    <details><summary>Was bekomme ich per WhatsApp?</summary><p>Sie erhalten einen Hinweis, dass eine neue Anrufnotiz bereitliegt. Die ausführliche Notiz und die Rückrufinformationen finden Sie im geschützten Dashboard nach der Anmeldung mit Ihrem persönlichen Zugang.</p></details>
    <details><summary>Muss ich mich selbst um die technische Einrichtung kümmern?</summary><p>Wir gehen die Einrichtung gemeinsam durch. Sie liefern die Informationen zu Ihrem Betrieb und prüfen die Antworten. Wir richten den Empfang ein und stimmen mit Ihnen die Rufumleitung sowie den WhatsApp-Empfänger ab.</p></details>
    <details><summary>Was kostet buerohelfer.ai für meinen Betrieb?</summary><p>Im Demogespräch besprechen wir Ihren Bedarf und die passenden Konditionen. Dabei klären wir auch die Einrichtung und mögliche Kosten Ihres Telefonanbieters für eine Rufumleitung.</p></details>
  </div>
</section></main><footer class="closing"><p>Sie kümmern sich ums Handwerk.<br>Wir kümmern uns ums Hallo.</p><a class="closing-name" href="#content">buerohelfer.ai</a><div class="closing-legal"><span>Ein Angebot der LunikLabs GmbH</span>${legalLinks}</div></footer>
    </div>`;
}
