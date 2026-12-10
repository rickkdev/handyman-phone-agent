import { icon, demoBookingUrl } from "./ui.js";

export const legalLinks = '<nav class="legal-links" aria-label="Rechtliches"><a href="/impressum">Impressum</a><a href="/datenschutz">Datenschutz</a><a href="/agb">AGB</a></nav>';

export function landingPage({ publicOnly = false } = {}) {
  return `<div class="landing-page approved-landing">
<header class="option-nav"><a class="brand option-brand" href="#content" aria-label="buerohelfer.ai Startseite">buerohelfer.ai</a><nav aria-label="Hauptnavigation"><a href="#so-funktionierts">So funktioniert’s</a><a href="#vorteile">Vorteile</a></nav>${publicOnly ? `<a class="option-login" href="${demoBookingUrl}" target="_blank" rel="noopener noreferrer">Demo vereinbaren ↗</a>` : '<a class="option-login" href="/login">Anmelden <span aria-hidden="true">↗</span></a>'}</header>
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
          <div class="wa-conversation"><span class="wa-day">Heute</span><div class="wa-message wa-incoming"><p class="wa-message-title">📞 <strong>Neue Anrufnotiz</strong></p><p>Eine neue Anrufnotiz liegt im geschützten Dashboard bereit.</p><p><span class="example-number">Dashboard öffnen</span></p><p>Bitte melden Sie sich mit Ihrem persönlichen Zugang an.<span class="wa-time-space"></span></p><span class="wa-time">10:42</span></div></div>
          <div class="wa-compose"><span class="wa-plus">＋</span><span class="wa-input">Nachricht</span><span class="wa-mic">${icon("mic")}</span></div><div class="iphone-home"><span></span></div></div>
        </div></div><p class="result-caption">Ein Anruf. Ein Hinweis in Ihrem WhatsApp.</p></article>
      </div>
</section>
<section class="benefits" id="vorteile"><div><span>01 / Erreichbar bleiben</span><h2>Ein offenes Ohr.<br>Auch wenn Sie anpacken.</h2></div><div><span>02 / Klarheit bekommen</span><h2>Das Anliegen geklärt.<br>Der Rückruf vorbereitet.</h2></div><div><span>03 / In Ruhe weiterarbeiten</span><h2>Ein Hinweis.<br>Direkt in Ihrem WhatsApp.</h2></div></section>
<section class="landing-how" id="so-funktionierts"><div class="how-copy"><span class="eyebrow">Einfach eingerichtet</span><h2>Sie geben den Rahmen vor.</h2><p>buerohelfer.ai nutzt die Informationen, die Sie für Ihren Betrieb hinterlegen. Sie können die Angaben prüfen und freigeben, bevor ein Telefonanschluss eingerichtet wird.</p></div><ol class="how-steps"><li><span>01</span><div><strong>Betrieb beschreiben</strong><p>Leistungen, Zeiten und Einsatzgebiet hinterlegen.</p></div></li><li><span>02</span><div><strong>Antworten abstimmen</strong><p>Prüfen, was der Empfang sagen und wann er weiterleiten soll.</p></div></li><li><span>03</span><div><strong>Rückrufe organisieren</strong><p>Erfasste Anliegen übersichtlich ansehen und bearbeiten.</p></div></li></ol></section></main><footer class="closing"><p>Sie kümmern sich ums Handwerk.<br>Wir kümmern uns ums Hallo.</p><a class="closing-name" href="#content">buerohelfer.ai</a><div class="closing-legal"><span>Ein Angebot der LunikLabs GmbH</span>${legalLinks}</div></footer>
    </div>`;
}
