# Verifikation der lokalen Version

Stand 3. Dezember 2026. Echte lokale Abläufe, Anbieter-Fixtures und echte Anbieterzugriffe werden getrennt bewertet.

Der abschließende Stand besteht aus 48 bestandenen Tests ohne übersprungene Tests. Eine unabhängige Prüfung mit gpt-6.2-astra hat die sechs zusätzlich gefundenen UI-/Datenfehler nach der Korrektur lokal verifiziert. Fünf UI-Regressionstests führen die tatsächlichen Handler mit simuliertem DOM, Mikrofon und HTTP-Antworten aus. Das ersetzt keine echte Mikrofon-/Providerprüfung.

## Lokale Produktprüfung

Die Anwendung wurde in der eigenen Chrome-Sitzung des Nutzers geprüft. Ein fiktives Inhaberkonto wurde über das echte Formular erstellt. Betriebswissen wurde gespeichert und freigegeben. Ein simulierter Anruf erzeugte eine deutsche Auskunft, eine gespeicherte Zusammenfassung und eine vorläufige Rückrufreservierung. Die Bestätigung im Kalender änderte ausschließlich den Rückrufstatus.

Eine Profiländerung wurde im WhatsApp-Simulator vorgeschlagen und mit der angezeigten Version freigegeben. Sie änderte dieselben Webdatensätze. Es wurde keine WhatsApp-Nachricht verschickt.

Desktop wurde visuell geprüft. Die sieben Dashboard-Seiten wurden bei 320 Pixel Layoutbreite auf horizontale Überläufe geprüft. Nach Korrektur der Grid-Mindestbreiten entsprach ihre Inhaltsbreite der Layoutbreite. Übersicht und Kalender wurden außerdem bei 390 Pixeln geprüft. Die Aufnahmefunktion erzeugte mit einer synthetischen Audioquelle eine abspielbare Browseraufnahme. Ohne Zustimmung blieb die Übertragung deaktiviert. Kein echtes Mikrofon wurde für diese Fixture benutzt.

`npm run verify` prüft HTTP-Endpunkte, Domänenverhalten und Adapter mit gekennzeichneten Fixtures. Enthalten sind Kontentrennung, Passwortsitzungen, CSRF/Origin/Host, Profilversionen, parallele Rückrufkonflikte, Stornierung, Sperrzeiten, Zeitzonen, Sommerzeitlücken, echte SQLite-Neustartpersistenz, sichere WhatsApp-Verknüpfung, fremde Absender/Kanäle, doppelte Webhooks, gleichzeitige Medienwiederholungen, widersprüchliche KI-Antworten, ungültige Kalenderdatentypen und Bereinigungsfehler. Dringende Anliegen und ausdrücklich abgelehnte Rückrufe haben eigene Regressionstests.

## Echte Anbieterzugriffe

| Zugriff | Ergebnis | Belegt nicht |
| --- | --- | --- |
| Twilio und Vapi GET-Audit | Zugangsdaten funktionieren. Referenznummer ist lokale US-Nummer mit Voice/SMS/MMS. Kein Twilio-WhatsApp-Sender. | OTP oder Telefonie der neuen Anwendung |
| Eigener Chrome, Twilio | WhatsApp-Seite zeigt „Get started with WhatsApp“. Keine Einrichtung ausgelöst. | Produktionsfreigabe |
| Eigener Chrome, Meta | Nach Anmeldung öffnet der Business-Pfad die Portfolio-Erstellung. Nicht abgesendet. | Ausschluss anderer Portfolios oder Registrierungen |
| Vapi Chat, fiktive Angaben | HTTP 402 wegen Kontozahlungsanforderung. Kein Profil geändert, keine Zahlung ausgelöst. | Erfolgreiche echte KI-Extraktion |
| ElevenLabs Scribe, synthetische Sprache | Echte Übertragung erfolgreich. Nicht leere Transkription mit 62 Zeichen. | Deutsche Gesprächsqualität oder echte WhatsApp-Medien |

Redigierte lokale Artefakte sind `.audit/provider-audit.json`, `.audit/ai-smoke.json` und `.audit/transcription-smoke.json`. Die wiederholbaren Audit-Skripte sind versioniert. Lokale Daten und Audit-Rohdaten bleiben von Git ausgeschlossen.

Die abschließenden Reviewbelege liegen lokal in `.audit/review.md`, `.audit/final-review.md` und `.audit/fixes-verified.md`. `docs/decisions.tsv` enthält den Entscheidungsnachweis. Ein Abgleich dieses Nachweises mit einem eindeutig zugeordneten vollständigen Hauptlauf-Transkript konnte nicht durchgeführt werden; stattdessen wurden die benannten Dateien, Testergebnisse und Toolbelege geprüft. Sechs CSS-Abschnittskommentare und zwei entbehrliche Codekommentare wurden entfernt. Es gibt keine offenen Kommentar-Constraints.

## Noch notwendige reale Telefonprüfungen

Nach ausdrücklicher Freigabe einer konkreten Zielnummer und deren Konfiguration fehlen:

1. Normalannahme eines Anrufs an die bestehende Geschäftsnummer vor Weiterleitung.
2. Nichtannahme, tatsächliche Verzögerung, Weiterleitung zur richtigen Mandanten-KI und deutsche KI-Offenlegung.
3. Sprachverständnis, Stimme, Unterbrechungen, Wissensantworten, unbekannte Antworten und Eskalation.
4. Verfügbarkeit und vorläufiger Rückruf mit gespeicherter Zusammenfassung.
5. Original-Anrufernummer, Mailboxkonflikte und gesondert gewünschte Besetzt-/Nichterreichbarkeitsregeln.
6. Zustellung der Zusammenfassung über einen tatsächlich verbundenen Kanal.
7. Wiederherstellung vorher gesicherter Anbieterregeln.

Direkter Anruf auf das KI-Ziel, Kopieren von Anweisungen oder Simulation bestätigt keine Rufumleitung.

## Noch notwendige reale WhatsApp-Prüfungen

Nach Senderregistrierung oder ausdrücklich freigegebener Sandbox und HTTPS-Konfiguration fehlen echte eingehende Texte und Sprachnachrichten, sichere Inhaberverknüpfung, unbekannte Absender, wiederholte Zustellungen, Opt-in/Widerruf, Antworten, Zusammenfassungen, Vorlagen außerhalb des Kundenservicefensters und fehlgeschlagene Zustellungen. Nach Registrierung der bestehenden Nummer müssen normale Telefonie und WhatsApp getrennt getestet werden.

Der produktive Versandprozess ist noch nicht implementiert. Signaturgeprüfte Statushandler sind lokal getestet. Diese Tests ersetzen keine echte Zustellbestätigung. Gleichzeitige Audio-Wiederholungen teilen sich einen Anbieteraufruf im laufenden Prozess. Ein Absturz nach Anbieterübertragung und vor Datenbankabschluss kann auf Wiederholung eine zweite Transkriptionsgebühr verursachen.

## Produktionsarbeit

Vapi-Chat-Zahlungsvoraussetzung klären, ohne automatisch Guthaben zu kaufen. Meta-Portfolio und Administrationsrechte bestätigen. Stabile öffentliche Endpunkte, Rufnummernzuordnung und eigene Secrets konfigurieren. Versandprozess mit Zustimmung, Vorlagen und Zustellzuständen implementieren. Datenhaltung, Backups, Migrationen, Kontowiederherstellung, Datenschutz, Aufbewahrung und Anbieterbereinigung umsetzen. Externe Kalender bleiben eine eigene optionale Integration.
