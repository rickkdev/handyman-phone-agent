import { landingPage, legalLinks } from "../public/landing.js";

const company = `<p>LunikLabs GmbH<br>Neuer Wall 10<br>20354 Hamburg<br>Deutschland</p>`;
const contact = `<a href="mailto:info@luniklabs.com">info@luniklabs.com</a>`;
const updated = "10. Dezember 2026";

export const publicPages = {
  "/": {
    title: "buerohelfer.ai · KI-Telefonempfang fürs Handwerk",
    description: "Ihr KI-Telefonempfang fürs Handwerk. buerohelfer.ai nimmt Anrufe entgegen, erfasst Rückrufwünsche und schickt Anrufhinweise in Ihr WhatsApp.",
  },
  "/impressum": {
    title: "Impressum · buerohelfer.ai",
    description: "Anbieter und Kontaktdaten von buerohelfer.ai, einem Angebot der LunikLabs GmbH in Hamburg.",
    body: `<h1>Impressum</h1><p class="legal-intro">buerohelfer.ai ist ein Angebot der LunikLabs GmbH.</p>
      <h2>Angaben gemäß § 5 DDG</h2>${company}
      <h2>Vertretung</h2><p>Geschäftsführer Marcel Kuhs</p>
      <h2>Kontakt</h2><p>E-Mail: ${contact}<br>Website: <a href="https://luniklabs.com">luniklabs.com</a></p>
      <h2>Handelsregister</h2><p>Amtsgericht Hamburg<br>HRB 172474</p>
      <h2>Umsatzsteuer-Identifikationsnummer</h2><p>Umsatzsteuer-Identifikationsnummer gemäß § 27a UStG: DE352562291</p>
      <h2>Verantwortlich für journalistisch-redaktionelle Inhalte</h2><p>Gemäß § 18 Abs. 2 MStV: Marcel Kuhs, Neuer Wall 10, 20354 Hamburg.</p>
      <h2>Verbraucherstreitbeilegung</h2><p>Wir sind weder verpflichtet noch bereit, an einem Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.</p>`,
  },
  "/datenschutz": {
    title: "Datenschutzerklärung · buerohelfer.ai",
    description: "Informationen zum Datenschutz bei buerohelfer.ai. Website, Kontakt, Demo-Termine und die Verarbeitung bei KI-Telefonempfang und WhatsApp.",
    body: `<h1>Datenschutzerklärung</h1><p class="legal-intro">Hier erfahren Sie, welche personenbezogenen Daten wir für unsere Website und unseren KI-Telefonempfang verarbeiten.</p><p>Stand: ${updated}</p>
      <h2>1. Verantwortlicher und Kontakt</h2>${company}<p>Für Datenschutzanfragen erreichen Sie uns unter ${contact}.</p><p>Für den Besuch dieser Website, Demo-Anfragen, Vertragsverwaltung und die Verwaltung von Geschäftskonten ist die LunikLabs GmbH verantwortlich. Für die Inhalte von Kundenanrufen ist grundsätzlich der jeweilige Handwerksbetrieb verantwortlich. Wir verarbeiten diese Inhalte nach seinen Weisungen, soweit ein entsprechender Vertrag zur Auftragsverarbeitung besteht.</p>
      <h2>2. Besuch der Website und Hosting</h2><p>Beim Abruf der Website verarbeitet unser Hosting-Dienstleister Vercel Inc., 440 N Barranca Avenue #4133, Covina, CA 91723, USA, technische Verbindungsdaten. Dazu gehören die IP-Adresse, Zeitpunkt, angeforderte URL, Browser- und Geräteinformationen sowie Fehler- und Sicherheitsinformationen. Dies ist notwendig, um die Website auszuliefern und vor Missbrauch zu schützen. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO. Unser berechtigtes Interesse besteht an einem sicheren und zuverlässigen Webangebot.</p><p>Informationen zur Verarbeitung durch Vercel finden Sie in der <a href="https://vercel.com/legal/privacy-notice">Datenschutzerklärung von Vercel</a> und unter <a href="https://vercel.com/legal/dpa">Vercel Auftragsverarbeitung</a>. Die Verarbeitung kann auch außerhalb der Europäischen Union, insbesondere in den USA, erfolgen. Einzelheiten zu Drittlandübermittlungen finden Sie in Abschnitt 8.</p>
      <h2>3. Cookies und Dienste auf dieser Website</h2><p>Die öffentliche Landingpage setzt selbst keine Cookies zu Analyse- oder Werbezwecken ein. Sie bindet keine Analysewerkzeuge, Werbepixel, externen Schriftarten oder Terminbuchungsformulare ein. Bilder und Schriften werden, soweit verwendet, als eigene Dateien ausgeliefert. Zum Lesen der öffentlichen Seiten ist kein Kundenkonto erforderlich.</p><p>Wenn ein persönlicher Kundenbereich bereitgestellt wird, werden technisch notwendige Sitzungsinformationen zur sicheren Anmeldung verwendet. Die Rechtsgrundlagen sind Art. 6 Abs. 1 lit. b und f DSGVO sowie, für unbedingt erforderliche Zugriffe auf Ihr Endgerät, § 25 Abs. 2 Nr. 2 TDDDG. Die öffentliche Landingpage lädt den Anmeldedienst nicht.</p>
      <h2>4. Kontakt und Demo-Buchung</h2><p>Wenn Sie uns per E-Mail kontaktieren, verarbeiten wir Ihre Kontaktangaben und den Inhalt Ihrer Anfrage zur Beantwortung. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO bei vertraglichen oder vorvertraglichen Anfragen; bei anderen Anliegen Art. 6 Abs. 1 lit. f DSGVO aufgrund unseres Interesses, Anfragen zu beantworten.</p><p>Der Link „Demo vereinbaren“ führt zu Calendly, einem externen Terminbuchungsdienst. Erst wenn Sie den Link öffnen, verlassen Sie unsere Website und stellen eine Verbindung zu Calendly her. Dort können Ihre Kontaktangaben, Terminauswahl, Zeitzone und technische Verbindungsdaten verarbeitet werden. Weitere Informationen enthält die <a href="https://calendly.com/legal/privacy-notice">Datenschutzerklärung von Calendly</a>. Eine Demo-Buchung bestellt keinen kostenpflichtigen Telefonempfang.</p>
      <h2>5. Geschäftskonten und Betriebswissen</h2><p>Bei Einrichtung eines freigeschalteten Kundenkontos verarbeiten wir die Kontaktdaten der zuständigen Personen, Zugangsdaten beziehungsweise Anmeldekennungen sowie die vom Betrieb bereitgestellten Informationen. Dazu gehören Leistungen, Einsatzgebiet, Öffnungszeiten, Kontaktdaten, häufige Fragen, Rückrufregeln und Freigaben. Rechtsgrundlage für Vertragspartner ist Art. 6 Abs. 1 lit. b DSGVO. Daten ihrer Beschäftigten verarbeiten wir auf Grundlage unseres berechtigten Interesses an der Vertragsabwicklung gemäß Art. 6 Abs. 1 lit. f DSGVO.</p><p>Für die Anmeldung kann Clerk eingesetzt werden. Bei aktivierter Anmeldung verarbeitet Clerk insbesondere E-Mail-Adresse, Anmeldekennungen, Sitzungs- und Sicherheitsdaten. Informationen finden Sie unter <a href="https://clerk.com/legal/privacy">Clerk Datenschutz</a>. Die öffentliche Landingpage stellt keinen selbstständigen Online-Vertragsschluss und keine offene Registrierung bereit.</p>
      <h2>6. KI-Telefonempfang, Rückrufe und WhatsApp</h2><p>Nach gesonderter Einrichtung kann der Telefonempfang eingehende Anrufe beantworten, freigegebenes Betriebswissen verwenden und vorläufige Rückrufwünsche aufnehmen. Dabei können Telefonnummer, Name, Anliegen, Gesprächsinhalte, Transkripte, Zusammenfassungen, Rückrufzeiten sowie Gesprächs- und Zustellmetadaten verarbeitet werden. Die KI stellt sich zu Beginn als KI vor. Die Anwendung fordert für Telefongespräche keine dauerhafte Audioaufzeichnung beim Telefonieanbieter an. Die Verarbeitung von Sprache zur Erkennung und Beantwortung des Anliegens bleibt davon unberührt.</p><p>Der Betrieb muss die Rechtsgrundlage für die Verarbeitung der Daten seiner Anrufer bestimmen und die erforderlichen Informationen sowie gegebenenfalls Einwilligungen bereitstellen. Aufnahmen dürfen nur mit der erforderlichen rechtlichen Grundlage erfolgen. Vor Verarbeitung echter Anruferdaten ist eine gesonderte Vereinbarung zur Auftragsverarbeitung nach Art. 28 DSGVO erforderlich. Anrufer können ihre Datenschutzrechte zunächst gegenüber dem angerufenen Betrieb geltend machen; wir unterstützen ihn dabei.</p><p>Für aktivierte Funktionen kommen folgende Dienste in Betracht:</p><ul>
        <li>Vapi für die technische Durchführung von KI-Gesprächen und die optionale KI-Auswertung des Betriebswissens.</li>
        <li>Anthropic für die KI-Antworten im Telefonempfang, Deepgram für Spracherkennung und ElevenLabs für Sprachausgabe.</li>
        <li>OpenAI über Vapi für die optionale strukturierte Erfassung von Betriebswissen. Die Übertragung dieser Angaben wird im Kundenbereich gesondert bestätigt.</li>
        <li>ElevenLabs für die gesondert bestätigte Transkription eingesprochener Angaben und, bei aktivierter Funktion, von WhatsApp-Sprachnachrichten.</li>
        <li>Twilio für Telefonie und den Versand beziehungsweise Empfang von WhatsApp-Nachrichten sowie WhatsApp/Meta als Nachrichtendienst.</li>
      </ul><p>Es werden nur die für die jeweils aktivierte Funktion benötigten Daten an den betreffenden Dienst übertragen. WhatsApp-Hinweise und Verwaltungsnachrichten werden erst nach Einrichtung und Freigabe des Empfängers versendet. Ein Widerruf der Versandfreigabe beendet künftige Benachrichtigungen. Benachrichtigungen zu neuen Anrufen enthalten keine Namen, Telefonnummern oder Zusammenfassungen von Anrufern. Sie verweisen auf den geschützten Kundenbereich. Nachrichten und darin von Ihnen übermittelte Angaben können auch auf den Geräten der Empfänger gespeichert sein. Verwenden Sie für vertrauliche Anliegen einen mit dem Betrieb abgestimmten Kommunikationsweg.</p><p>Rückrufwünsche und KI-Zusammenfassungen sind Vorschläge zur Bearbeitung durch den Betrieb. Es erfolgt durch die Anwendung keine ausschließlich automatisierte Entscheidung mit rechtlicher oder vergleichbar erheblicher Wirkung im Sinne von Art. 22 DSGVO.</p>
      <h2>7. Speicherdauer und Löschung</h2><p>Kontaktanfragen speichern wir so lange, wie dies für die Bearbeitung und gegebenenfalls die Anbahnung eines Vertrags erforderlich ist. Vertrags- und Kontodaten bleiben für die Vertragsabwicklung gespeichert. Gesetzliche Aufbewahrungspflichten und die Geltendmachung oder Abwehr von Rechtsansprüchen können eine weitere Speicherung erfordern. Danach werden die Daten gelöscht.</p><p>Für den Kundenbereich sieht die anwendungsseitige Bereinigung grundsätzlich 30 Tage für abgeschlossene Gesprächsinhalte und Nachrichten sowie 90 Tage für technische Ereignisse und Prüfprotokolle vor. Laufende Gespräche und offene Rückrufanfragen sind davon ausgenommen. Betriebsprofile, Profilhistorie und Kontodaten werden durch diese zeitliche Bereinigung nicht automatisch vollständig gelöscht. Sicherungskopien und Daten bei externen Diensten unterliegen gesonderten Aufbewahrungs- und Löschverfahren. Für die konkrete Beendigung eines Kundenkontos und die Rückgabe oder Löschung von Auftragsdaten sind die vertraglichen Vereinbarungen maßgeblich.</p>
      <h2>8. Empfänger und Verarbeitung außerhalb der EU</h2><p>Zugriff erhalten zuständige Mitarbeitende und die für die jeweilige Leistung erforderlichen Dienstleister. Soweit Dienstleister in unserem Auftrag handeln, ist die Verarbeitung durch eine Vereinbarung nach Art. 28 DSGVO zu regeln. Je nach Dienst und Konfiguration sind Übermittlungen in Drittländer, insbesondere die USA, möglich.</p><p>Eine Übermittlung setzt die Voraussetzungen der Art. 44 ff. DSGVO voraus. In Betracht kommen ein Angemessenheitsbeschluss der EU-Kommission, einschließlich des EU-US Data Privacy Framework bei gültig zertifizierten Empfängern, oder EU-Standardvertragsklauseln mit erforderlichen ergänzenden Maßnahmen. Welche Grundlage im konkreten Fall gilt, hängt vom jeweiligen Empfänger und der vereinbarten Verarbeitung ab. Auskünfte dazu erhalten Sie unter ${contact}. Wir geben keine pauschale Zusage, dass sämtliche KI- und Kommunikationsdienste ausschließlich innerhalb der EU verarbeiten.</p>
      <h2>9. Ihre Rechte</h2><p>Sie haben im Rahmen der gesetzlichen Voraussetzungen das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung und Datenübertragbarkeit gemäß Art. 15 bis 20 DSGVO. Eine erteilte Einwilligung können Sie jederzeit mit Wirkung für die Zukunft widerrufen. Die Verarbeitung vor dem Widerruf bleibt rechtmäßig.</p><p><strong>Widerspruchsrecht:</strong> Werden Daten auf Grundlage von Art. 6 Abs. 1 lit. f DSGVO verarbeitet, können Sie aus Gründen, die sich aus Ihrer besonderen Situation ergeben, gemäß Art. 21 DSGVO widersprechen. Gegen eine Verarbeitung zu Zwecken der Direktwerbung können Sie jederzeit ohne Angabe von Gründen widersprechen.</p><p>Sie können sich gemäß Art. 77 DSGVO bei einer Datenschutzaufsichtsbehörde beschweren. Für unseren Sitz ist der <a href="https://datenschutz-hamburg.de/service-information/beschwerde-oder-hinweis-einreichen">Hamburgische Beauftragte für Datenschutz und Informationsfreiheit</a> zuständig. Sie können sich auch an die Behörde Ihres gewöhnlichen Aufenthaltsorts oder Arbeitsplatzes wenden.</p>
      <h2>10. Bereitstellung von Daten und Änderungen</h2><p>Die Angabe von Daten ist grundsätzlich freiwillig. Ohne technische Verbindungsdaten können wir die Website nicht ausliefern; ohne erforderliche Kontakt- und Kontodaten können wir Anfragen beziehungsweise den vereinbarten Dienst nicht bearbeiten. Wir aktualisieren diese Hinweise, wenn sich die Verarbeitung oder die gesetzlichen Anforderungen ändern.</p>`,
  },
  "/agb": {
    title: "Allgemeine Geschäftsbedingungen · buerohelfer.ai",
    description: "Allgemeine Geschäftsbedingungen für den KI-Telefonempfang buerohelfer.ai der LunikLabs GmbH für Geschäftskunden.",
    body: `<h1>Allgemeine Geschäftsbedingungen</h1><p class="legal-intro">Für Geschäftskunden von buerohelfer.ai, einem Angebot der LunikLabs GmbH.</p><p>Stand: ${updated}</p>
      <h2>1. Anbieter und Geltung</h2><p>Vertragspartner ist die LunikLabs GmbH, Neuer Wall 10, 20354 Hamburg, Deutschland, vertreten durch Geschäftsführer Marcel Kuhs. Kontakt: ${contact}. Diese Bedingungen gelten, soweit sie in den Vertrag einbezogen wurden, für die Bereitstellung von buerohelfer.ai an Unternehmer im Sinne von § 14 BGB, juristische Personen des öffentlichen Rechts und öffentlich-rechtliche Sondervermögen. Das Angebot richtet sich nicht an Verbraucher.</p><p>Individuell getroffene Vereinbarungen haben Vorrang. Abweichende Geschäftsbedingungen des Kunden gelten nur, wenn wir ihnen ausdrücklich zustimmen.</p>
      <h2>2. Vertragsschluss und Leistungsumfang</h2><p>Die Darstellung auf der Website und die Buchung einer Demo sind noch kein verbindliches Angebot zum Abschluss eines kostenpflichtigen Vertrags. Ein Vertrag kommt durch eine gesonderte Vereinbarung oder unsere Auftragsbestätigung in Textform zustande. Leistungsumfang, Aktivierung, Entgelte, Nutzungsgrenzen, Vertragslaufzeit und Kündigungsfristen ergeben sich aus dem jeweiligen Angebot und der Auftragsbestätigung.</p><p>buerohelfer.ai unterstützt Handwerksbetriebe bei der telefonischen Erreichbarkeit. Je nach vereinbartem und freigeschaltetem Umfang nimmt eine KI Anrufe entgegen, beantwortet Fragen anhand freigegebener Betriebsinformationen, erfasst Anliegen und vorläufige Rückrufwünsche und stellt Zusammenfassungen im geschützten Kundenbereich bereit. WhatsApp kann Sie mit einem Hinweis und einem Link zum Dashboard über neue Anrufnotizen informieren. Eine externe Kalenderanbindung oder verbindliche Buchung von Arbeits- und Serviceterminen ist ohne ausdrückliche Vereinbarung nicht geschuldet.</p>
      <h2>3. Einrichtung und Mitwirkung</h2><p>Der Zugang wird persönlich eingerichtet. Der Kunde benennt berechtigte Ansprechpartner und hält Zugangsdaten geheim. Er informiert uns unverzüglich bei einem Verdacht auf Missbrauch. Er ist für die Richtigkeit und Aktualität seiner Betriebsinformationen, Antwortregeln, Kontaktdaten und Rückrufzeiten verantwortlich und prüft KI-gestützte Entwürfe vor der Freigabe.</p><p>Telefonanschluss, Rufumleitung, WhatsApp-Empfänger und weitere externe Verbindungen werden gesondert eingerichtet und freigeschaltet. Der Kunde muss über die erforderlichen Nutzungsrechte und Berechtigungen verfügen. Die Einrichtung eines Kundenkontos allein aktiviert keine Telefonie. Rufnummernübernahmen, neue Rufnummern und zusätzliche Integrationen bedürfen einer eigenen Vereinbarung.</p>
      <h2>4. Grenzen der KI und Verantwortung des Betriebs</h2><p>KI-Antworten, Transkripte und Zusammenfassungen können unvollständig oder fehlerhaft sein. Der Kunde prüft diese Informationen vor geschäftlichen Entscheidungen und bearbeitet Rückrufanfragen selbst. Ein erfasster Rückrufwunsch ist vorläufig und wird erst durch den Betrieb bestätigt. Die Anwendung erteilt keine fachliche, rechtliche oder medizinische Beratung und ersetzt keine Prüfung durch den Betrieb.</p><p>Der Dienst ist kein Notruf- oder Rettungsdienst und darf nicht als alleiniger Kommunikationsweg für lebenswichtige, sicherheitskritische oder zeitkritische Anliegen eingesetzt werden. Bei Gefahr sind die zuständigen Notrufstellen zu kontaktieren.</p>
      <h2>5. Zulässige Nutzung und Verfügbarkeit</h2><p>Der Kunde darf den Dienst nur rechtmäßig und im vereinbarten Umfang nutzen. Untersagt sind insbesondere Täuschung über die Identität des Anbieters, rechtswidrige Gesprächsaufnahmen, unbefugte Verarbeitung personenbezogener Daten, unerwünschte Massenkommunikation sowie Eingriffe in die Sicherheit des Dienstes.</p><p>Die Nutzung erfordert geeignete Endgeräte und eine Internet- beziehungsweise Telefonverbindung. Die Leistung ist von Telekommunikationsnetzen und externen Diensten abhängig. Eine bestimmte Verfügbarkeit, Zustelldauer, Erkennungsqualität oder ständige Erreichbarkeit wird nur geschuldet, wenn sie ausdrücklich vereinbart wurde. Gesetzliche Mängelrechte bleiben unberührt. Wir informieren über geplante wesentliche Einschränkungen, soweit dies zumutbar und vorhersehbar ist.</p>
      <h2>6. Datenschutz und Kommunikation</h2><p>Für eigene Verwaltungsdaten gelten unsere <a href="/datenschutz">Datenschutzhinweise</a>. Soweit wir Anruferdaten im Auftrag verarbeiten, schließen die Parteien vor Beginn dieser Verarbeitung eine gesonderte Vereinbarung zur Auftragsverarbeitung gemäß Art. 28 DSGVO. Diese AGB ersetzen keine solche Vereinbarung.</p><p>Der Kunde ist für die Zulässigkeit der von ihm veranlassten Datenverarbeitung verantwortlich. Er stellt die erforderlichen Informationen über den KI-Einsatz bereit und holt erforderliche Einwilligungen ein. Für WhatsApp werden nur freigegebene Empfänger verwendet. WhatsApp-Hinweise zu neuen Anrufen verweisen auf den geschützten Kundenbereich. Dort können Zusammenfassungen personenbezogene Angaben von Anrufern enthalten. Ein Widerruf der Versandfreigabe beendet künftige WhatsApp-Benachrichtigungen.</p>
      <h2>7. Entgelte, Laufzeit und Beendigung</h2><p>Preise, Abrechnungszeiträume, etwaige verbrauchsabhängige Kosten und Zahlungsfristen werden vor Vertragsschluss im Angebot festgelegt. Eine Demo-Buchung löst keine laufenden Entgelte aus. Zusätzliche kostenpflichtige Leistungen setzen eine entsprechende Beauftragung voraus.</p><p>Laufzeit, Verlängerungen und ordentliche Kündigungsfristen richten sich nach der individuellen Vereinbarung; fehlt eine solche Regelung, gelten die gesetzlichen Bestimmungen. Das Recht zur außerordentlichen Kündigung aus wichtigem Grund bleibt unberührt. Kündigungen können in Textform, insbesondere per E-Mail an ${contact}, erklärt werden.</p><p>Nach Vertragsende wird der Zugang beendet. Der Kunde fordert benötigte Daten rechtzeitig über die vereinbarten Exportmöglichkeiten oder bei uns an. Rückgabe und Löschung von Auftragsdaten richten sich nach der Vereinbarung zur Auftragsverarbeitung und gesetzlichen Pflichten.</p>
      <h2>8. Störungen und Sperrung</h2><p>Der Kunde meldet erkennbare Störungen mit den für die Prüfung erforderlichen Informationen. Bei konkreten Anhaltspunkten für rechtswidrige Nutzung, einer erheblichen Sicherheitsgefahr oder einer wesentlichen Vertragsverletzung können wir betroffene Funktionen verhältnismäßig einschränken. Wir informieren den Kunden über Grund und Umfang und geben ihm Gelegenheit zur Abhilfe, soweit keine sofortige Maßnahme erforderlich ist. Die Einschränkung wird aufgehoben, sobald der Grund entfällt.</p>
      <h2>9. Haftung</h2><p>Wir haften unbeschränkt bei Vorsatz und grober Fahrlässigkeit, bei Verletzung von Leben, Körper oder Gesundheit, nach dem Produkthaftungsgesetz sowie bei Übernahme einer Garantie oder arglistigem Verschweigen eines Mangels. Bei leicht fahrlässiger Verletzung wesentlicher Vertragspflichten ist die Haftung auf den bei Vertragsschluss vorhersehbaren, vertragstypischen Schaden begrenzt. Wesentliche Vertragspflichten sind solche, deren Erfüllung die ordnungsgemäße Durchführung des Vertrags erst ermöglicht und auf deren Einhaltung der Kunde regelmäßig vertrauen darf. Im Übrigen ist die Haftung für leichte Fahrlässigkeit ausgeschlossen. Zwingende gesetzliche Haftung bleibt unberührt.</p>
      <h2>10. Schlussbestimmungen</h2><p>Es gilt deutsches Recht unter Ausschluss des UN-Kaufrechts. Ist der Kunde Kaufmann, eine juristische Person des öffentlichen Rechts oder ein öffentlich-rechtliches Sondervermögen, ist Hamburg Gerichtsstand. Gesetzliche ausschließliche Gerichtsstände bleiben unberührt.</p><p>Änderungen dieser Bedingungen für bestehende Verträge bedürfen einer wirksamen Vereinbarung. Das bloße Veröffentlichen einer neuen Fassung ändert bestehende Verträge nicht. Ist eine Bestimmung unwirksam, bleiben die übrigen Bestimmungen wirksam; an ihre Stelle treten die gesetzlichen Vorschriften.</p>`,
  },
};

const escape = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

export function siteOrigin(config = {}) {
  return config.publicOrigin || "https://buerohelfer.ai";
}

export function sitemap(origin) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Object.keys(publicPages).map((path) => `<url><loc>${escape(origin + path)}</loc></url>`).join("")}</urlset>\n`;
}

export function robots(origin) {
  return `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin\nDisallow: /login\nDisallow: /accept-invitation\nDisallow: /hero-options\nDisallow: /logo-options\nSitemap: ${origin}/sitemap.xml\n`;
}

export function renderPublicDocument(template, path, origin, { publicOnly = false } = {}) {
  const page = publicPages[path];
  const body = path === "/" ? landingPage({ publicOnly }) : `<div class="landing-page legal-page"><header class="landing-nav"><div class="landing-nav-inner"><a class="brand" href="/">buerohelfer.ai</a><a href="/">Zur Startseite</a></div></header><main id="content" class="legal-content">${page.body}</main><footer class="landing-footer"><a class="brand" href="/">buerohelfer.ai</a><span>© ${new Date().getFullYear()} LunikLabs GmbH</span>${legalLinks}</footer></div>`;
  const canonical = escape(origin + path);
  const image = escape(origin + "/social-preview.png");
  const structuredData = path === "/" ? `<script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", "@id": `${origin}/#organization`, name: "LunikLabs GmbH", url: origin,
        email: "info@luniklabs.com", address: { "@type": "PostalAddress", streetAddress: "Neuer Wall 10", postalCode: "20354", addressLocality: "Hamburg", addressCountry: "DE" } },
      { "@type": "WebSite", "@id": `${origin}/#website`, url: origin, name: "buerohelfer.ai", inLanguage: "de-DE", publisher: { "@id": `${origin}/#organization` } },
    ],
  }).replace(/</g, "\\u003c")}</script>` : "";
  const head = `${structuredData}<meta name="description" content="${escape(page.description)}" />
    <meta name="robots" content="index, follow, max-image-preview:large" />
    <title>${escape(page.title)}</title>
    <link rel="canonical" href="${canonical}" />
    <meta property="og:type" content="website" />
    <meta property="og:locale" content="de_DE" />
    <meta property="og:site_name" content="buerohelfer.ai" />
    <meta property="og:title" content="${escape(page.title)}" />
    <meta property="og:description" content="${escape(page.description)}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${image}" />
    <meta property="og:image:secure_url" content="${image}" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="buerohelfer.ai. KI-Telefonempfang fürs Handwerk. Ein Anruf kommt. Der Kopf bleibt frei." />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escape(page.title)}" />
    <meta name="twitter:description" content="${escape(page.description)}" />
    <meta name="twitter:image" content="${image}" />
    <meta name="twitter:image:alt" content="buerohelfer.ai. KI-Telefonempfang fürs Handwerk." />`;
  return template.replace("<!-- page-head -->", head)
    .replace("<!-- page-content -->", body)
    .replace("<!-- page-script -->", path === "/" && !publicOnly ? '<script type="module" src="/app.js"></script>' : "");
}

export function renderAppDocument(template) {
  return template.replace("<!-- page-head -->", '<meta name="robots" content="noindex, nofollow" /><title>Anmelden · buerohelfer.ai</title>')
    .replace("<!-- page-content -->", '<div class="loading">buerohelfer.ai wird geladen …</div>')
    .replace("<!-- page-script -->", '<script type="module" src="/app.js"></script>');
}

export function renderNotFoundDocument(template) {
  return template.replace("<!-- page-head -->", '<meta name="robots" content="noindex, nofollow" /><title>Seite nicht gefunden · buerohelfer.ai</title>')
    .replace("<!-- page-content -->", `<div class="landing-page"><main id="content" class="legal-content"><h1>Seite nicht gefunden</h1><p>Diese Seite ist nicht verfügbar.</p><p><a href="/">Zur Startseite</a></p></main><footer class="landing-footer">${legalLinks}</footer></div>`)
    .replace("<!-- page-script -->", "");
}
