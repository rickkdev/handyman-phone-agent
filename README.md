# Werkannahme

Plan für den Produktionsstart mit zwei Designpartnern: [Checkliste mit Voraussetzungen, Alternativen und Abnahmekriterien](docs/production-checklist.md).

Deutscher KI-Telefonempfang für Handwerks- und Servicebetriebe. Eigenständiges Projekt mit Inhaberkonten, Betriebswissen, Zusammenfassungen, Rückrufkalender und WhatsApp-Inhaberassistenz.

## Lokal starten

Node.js 24 oder neuer ist erforderlich. Keine Laufzeitpakete, kein Docker und keine Referenzdatenbank werden benötigt.

```powershell
npm run dev
```

Öffnen Sie [die lokale Anwendung](http://127.0.0.1:8791). Erstellen Sie ein eigenes Konto mit Inhabernummer und Passwort. Dabei werden keine SMS und keine Anrufe ausgelöst. Die Telefonnummer allein erlaubt keinen Zugriff.

Der Server liest ausschließlich benötigte Variablen aus `../phone-agent-template/.env`. Er kopiert diese Datei nicht. Er verwendet weder deren Datenbank noch deren Rufnummer als automatische Kundenzuordnung. Er startet keine Referenzskripte. `REFERENCE_ENV_PATH` kann einen anderen serverseitigen Quellpfad angeben.

Lokale Daten, Sitzungsschlüssel und der eigene Webhook-Schlüssel liegen in `.local/` und sind von Git ausgeschlossen. `APP_DATA_DIR` und `PORT` ändern Datenpfad und lokalen Port. Starten Sie aus diesem Projektverzeichnis.

## Den Kernablauf ausprobieren

1. Öffnen Sie **Betriebswissen**. Füllen Sie das Formular aus oder laden Sie ausdrücklich fiktive Beispieldaten.
2. Speichern Sie den Entwurf. Prüfen Sie die Felder und geben Sie die gespeicherte Version frei.
3. Öffnen Sie **Empfang testen**. Geben Sie einen fiktiven Anrufer und ein Anliegen ein. Wählen Sie bei Bedarf ein freies Rückruffenster.
4. Prüfen Sie Antwort und Zusammenfassung. Die regelbasierte Simulation startet keinen Telefonanruf. Der Rückruf bleibt vorläufig.
5. Bestätigen oder stornieren Sie ihn im **Rückrufkalender**. Bestätigung bedeutet ausschließlich einen Rückruftermin.
6. Senden Sie im lokalen **WhatsApp**-Simulator `Profil: Leistungen = Sanitär und Heizung`. Die Änderung erscheint als Entwurf im Web.
7. Prüfen Sie den Entwurf und senden Sie `Freigeben VERSION` mit der angezeigten Versionsnummer. Erst dann nutzt der Empfang die neuen Angaben.

**In eigenen Worten** unterstützt lokale Feldzuordnung oder echte KI-Auswertung. Ohne Übertragungszustimmung erkennt die lokale Zuordnung beschriftete Angaben. Mit ausdrücklicher Zustimmung überträgt der Server Text und Profilentwurf an Vapi Chat. Die KI erzeugt nur einen prüfbaren Entwurf. Widersprüche, Rückfragen und veraltete Versionen werden abgefangen. Der echte Test am 03.12.2026 scheiterte an Vapis HTTP-402-Kontovoraussetzung. Es fehlt kein erneut einzufügender Vapi-Schlüssel. Formular und lokale Feldzuordnung bleiben verfügbar.

**Sprachnotiz** nimmt direkt im Browser auf. Erst Ihre Zustimmung überträgt Audio an ElevenLabs. Danach können Sie die Transkription korrigieren. Zusätzliche KI-Auswertung bei Vapi benötigt eine separate Zustimmung. Ein echter synthetischer Transkriptionstest war erfolgreich. Ein Einrichtungsanruf lässt sich mit Zustimmung vormerken; er wird noch nicht ausgeführt.

## Wiederholbar prüfen

```powershell
npm test
npm run verify
node scripts/provider-audit.mjs
```

Die Tests verwenden isolierte SQLite-Datenbanken und gekennzeichnete Anbieter-Fixtures. Sie prüfen echte lokale HTTP-Endpunkte, Kontentrennung, Freigaben, Rückrufkonflikte, Neustartpersistenz, signierte Webhooks und doppelte Zustellung. Der Provider-Audit verwendet ausschließlich GET und gibt keine Secrets, vollständigen Nummern oder Kontokennungen aus.

Optionale echte Anbieterprüfungen mit ausschließlich synthetischen Testdaten können vorhandenes API-Guthaben verbrauchen. Sie kaufen nichts und erzeugen keine Telefonate oder WhatsApp-Nachrichten.

```powershell
node scripts/integration-smoke.mjs --allow-provider
node scripts/transcription-smoke.mjs PFAD_ZUR_SYNTHETISCHEN.wav --allow-provider
```

Der KI-Test erzeugt einen neuen isolierten Vapi-Textchat und löscht nur diesen Chat nach Verarbeitung. Fehlgeschlagene Bereinigungen bleiben als gesperrte Aufträge erhalten. Chatlöschung belegt keine Löschung separater API-Logs beim Anbieter.

## Grenzen der ersten Version

Telefonie und produktiver WhatsApp-Versand sind noch nicht angeschlossen. Empfangstest und WhatsApp-Simulator sind regelbasiert. Die echte Telefonkonfiguration mit deutscher Stimme und Werkzeugen ist vorbereitet, aber nicht durch einen echten Anruf geprüft. Ein externer Kalender ist nicht verbunden.

Die Referenznummer ist eine lokale US-Twilio-Nummer. Im geprüften Twilio-Konto gibt es keinen registrierten WhatsApp-Sender. Meta zeigte nach Anmeldung die Erstellung eines Business-Portfolios. Es wurde nichts angelegt. Nummernregistrierung, Rufumleitung, Nachricht, Telefonat und Veröffentlichung benötigen jeweils die vorherige ausdrückliche Freigabe.

Versandprozess, Opt-in-Verwaltung, genehmigte Vorlagen, Wiederholungen und automatische Anbieterbereinigung bleiben Produktionsarbeit. Aufträge bleiben sichtbar gesperrt. Vor Kundenbetrieb fehlen außerdem HTTPS-Betrieb, Backups, Migrationen, Aufbewahrung/Löschung, Konto-Wiederherstellung, verifizierter Erstzugang und geeignete Anbieter-/Datenschutzvereinbarungen. SQLite ist auf einen lokalen Anwendungsprozess ausgelegt.

Details stehen im [Prüfbericht](docs/verification.md), im [Integrationsplan](docs/integrations.md), im [Referenzreview](docs/reference-review.md) und in der [Architektur](docs/architecture.md).
