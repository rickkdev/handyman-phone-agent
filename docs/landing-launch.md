# Landingpage auf Vercel veröffentlichen

Die öffentliche Landingpage für `https://buerohelfer.ai` wird als statische Website gebaut. Sie enthält Startseite, Impressum, Datenschutz, AGB, Social-Vorschaubild, Icons, Sitemap und Fehlerseite. Die Texte und das Design stammen aus denselben Dateien wie die öffentliche Ansicht des Node-Dienstes.

## Lokal prüfen

Mit Node 24 oder neuer ausführen:

```sh
npm ci
npm run build:landing
npm run verify
```

`dist-landing/` enthält das veröffentlichbare Ergebnis. Der Build benötigt keine `.env` und keine Anbieter-Zugangsdaten. `npm run assets:brand` erstellt die eingecheckten PNG- und ICO-Dateien aus den SVG-Vorlagen neu. Dieser optionale Befehl verwendet das auf macOS vorhandene `sips`.

## Vercel konfigurieren

Das Repository als Vercel-Projekt importieren. `vercel.json` legt folgende Einstellungen fest:

- Framework Preset: Other
- Build Command: `npm run build:landing`
- Output Directory: `dist-landing`
- Node.js: 24.x
- Domain: `buerohelfer.ai`

Für diesen Build werden keine Umgebungsvariablen benötigt. Keine bestehenden Telefonie-, Clerk- oder WhatsApp-Zugangsdaten in das statische Projekt übernehmen. Die Veröffentlichung und Änderungen an DNS oder Domainzuordnung benötigen eine gesonderte Freigabe.

Die Navigation bietet die bestehende externe Calendly-Demo-Buchung an. Der alte Pfad `/login` führt auf die Startseite zurück. Der Build veröffentlicht keinen Kundenbereich, keine APIs und keine Designentwürfe. Der Node-Dienst mit SQLite kann nicht als diese statische Vercel-Website betrieben werden. Sein persönlicher Login bleibt beim normalen Start des Node-Dienstes verfügbar.

## Vor der Veröffentlichung

Die Unternehmensangaben wurden mit `https://luniklabs.com/impressum` abgeglichen. Die rechtlichen Themen wurden mit den deutschen Website-, Webapp- und AGB-Seiten von Fonio verglichen. Die Texte sind eigenständig für die Funktionen von buerohelfer.ai formuliert. Sie übernehmen keine österreichischen Vertragsregeln, Preise oder Zusagen zu Hosting und KI-Anbietern.

Den Vercel-Vertrag zur Auftragsverarbeitung und die konkrete Projektkonfiguration prüfen. Die Datenschutzerklärung nennt Vercel als Website-Host. Sie behauptet keine ausschließlich europäische Verarbeitung. Die Absicherung der tatsächlichen Drittlandübermittlungen muss zur vereinbarten Verarbeitung passen.

Die Rechtstexte sind ein an den Quellcode angepasstes Arbeitsdokument, keine anwaltlich geprüfte Freigabe. Vor dem Betrieb mit echten Anruferdaten sind die Kunden-AVV und die Vereinbarungen mit tatsächlich eingesetzten Anbietern abzuschließen beziehungsweise zu prüfen. Die Datenschutzhinweise müssen dann die tatsächliche Kundenbereich-Infrastruktur, Anbieter, Speicherfristen und Transfergrundlagen beschreiben. Der statische Website-Build aktiviert diese Dienste nicht.

Nach einer autorisierten Veröffentlichung die HTTPS-Erreichbarkeit, beide Domainvarianten, Weiterleitungen, `/robots.txt`, `/sitemap.xml`, `/social-preview.png`, alle Rechtstexte und eine unbekannte URL prüfen. Social-Plattformen können frühere Vorschaudaten zwischenspeichern. Eine lokale Prüfung beweist weder das öffentliche TLS-Zertifikat noch die Vorschau bei WhatsApp, LinkedIn oder anderen Plattformen.
