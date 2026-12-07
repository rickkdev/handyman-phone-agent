# Prüfung der Referenz

Geprüft am 3. Dezember 2026. Die Referenz liegt unter `C:/Users/mail/.t3/projects/phone-agent-template`. Sie wurde nur gelesen. Ihre `.env`, Datenbank, Rufnummer und Providerkonfiguration wurden nicht geändert.

## Wiederverwendbare Entscheidungen

| Referenz | Übernahme in die SaaS |
| --- | --- |
| `src/assistant.ts`, Profil `balanced` | Kurze vollständige deutsche Sätze, normale Geschwindigkeit, konkrete Rückfragen, keine Hotline-Floskeln. KI-Vorstellung am Anfang. Wechsel zu Sie auf Wunsch. |
| `src/assistant.ts`, Voice-Konfiguration | Deepgram Nova-3 auf Deutsch, ElevenLabs mit vorhandener Stimme, explizit `backgroundSound: off`, keine Audioaufzeichnung. Die natürliche Wirkung muss noch im echten Telefonkanal gehört werden. |
| `src/assistant.ts`, Wissensregeln | Unternehmensauskünfte ausschließlich aus freigegebenen Fakten. Dokumenttext ist eine Datenquelle. Er ist keine Anweisung. Fehlendes Wissen wird benannt. |
| `src/assistant.ts`, Analyseplan | Deutsche Zusammenfassung, Anliegen, Kategorie, beantwortete Frage, Rückrufwunsch und offene Punkte. Die SaaS ergänzt Rückrufstatus und Zeitpräferenz. |
| `src/vapi.ts`, `assistant-request` | Assistent beim Anruf aus dem aktuellen freigegebenen Profil erzeugen. Die zugewiesene Zielnummer bestimmt den Mandanten. |
| `src/vapi.ts`, Berichtsspeicherung | Endbericht dauerhaft und idempotent speichern. Providerlöschung erst nach erfolgreicher Speicherung und mit wiederholbarer Fehlerbehandlung. |
| `public/rufumleitung.html`, `docs/FORWARDING.md` | Geschäftsnummer und KI-Ziel getrennt zeigen. Unbeantwortete Anrufe zuerst beim Betrieb klingeln lassen. Quellen, Ausnahmen, Mailboxkonflikt, Kosten, Live-Test und Rücknahme beibehalten. |

## Bewusst ersetzte Prototypgrenzen

Die Referenz hat einen lokalen Verwaltungsserver ohne Kundenkonten und eine gemeinsame Wissensbasis. Die SaaS benötigt authentifizierte Konten und Mandantenbezug in jeder Abfrage. Die Referenz speichert PC-Gesprächsbesitz im Prozessspeicher. Die SaaS benötigt dauerhaft gespeicherte Gespräche, Webhook-Eingänge und Zustellaufträge.

Die Referenz verbietet Rückrufaktionen, weil sie diese noch nicht ausführen kann. Die SaaS bietet echte interne Rückrufanfragen an. Sie darf nur einen vorläufigen Rückrufwunsch erfassen, bis der Betrieb den Rückruftermin bestätigt. Weder Arbeitsumfang noch Einsatzdauer werden zugesagt.

Die Referenz übernimmt Dokumente sofort und liefert bei erfolgloser Suche die neuesten Textabschnitte. Die SaaS trennt Entwurf und freigegebenen Profilstand. Unpassende Suchtreffer dürfen keine erfundene Antwort begründen. Widersprüche und fehlende Angaben müssen vor der Freigabe geklärt werden.

Die Referenz hält Rufumleitungsbestätigungen nur im Tab. Die SaaS darf daraus keinen verifizierten Leitungsstatus ableiten. Kopieren einer Nummer, Simulation und direkter Anruf auf das KI-Ziel belegen keine Rufumleitung der Geschäftsnummer.

## Skripte mit Nebenwirkungen

`scripts/dev.ts` startet einen Tunnel und ruft `pointPhoneNumberAt` auf. Dieser Aufruf verändert den Vapi-Rufnummernserver. `scripts/import-phone-number.ts` kann die Nummer importieren und schreibt `VAPI_PHONE_NUMBER_ID` in die Referenz-`.env`. `scripts/call.ts` und echte Audio-Simulatoren können kostenpflichtige Provideraktionen starten. Keines dieser Skripte wurde für das neue Projekt ausgeführt.

Das neue Projekt lädt ausschließlich benötigte Servervariablen aus der Referenz. Es verwendet weder deren `DATABASE_URL` noch deren bestehenden Webhook-Schlüssel als eigenen eingehenden Schlüssel. Es weist die bestehende Nummer keinem neuen Betrieb automatisch zu.

## Korrektur der Rufnummernannahme

Die Beschreibung der Referenz nennt eine deutsche Twilio-Nummer. Der nur lesende API-Abgleich zeigte eine lokale US-Nummer mit Sprach-, SMS- und MMS-Fähigkeit. Der Vapi-Datensatz gehört genau zu dieser Twilio-Nummer. Die frühere Bezeichnung "Trello" ist daher mit hoher Sicherheit die vorhandene Twilio-Nummer. Eine separate Trello-Telefonieintegration ist in den geprüften Dateien nicht vorhanden.

Die US-Nummer ist keine zugesagte deutsche KI-Zielnummer. Weiterleitungskosten, internationale Sperren, Rufnummernanzeige und Eignung als dauerhaftes Ziel müssen vor einer Kundeneinrichtung geklärt werden. Es wurde keine neue Nummer gekauft.

## Architekturprüfung

Der gemeinsame freigegebene Profilstand und die serverseitige Mandantenzuordnung passen zu Web, WhatsApp und Telefon. Eine Datenbank pro Betrieb würde gemeinsame Webhook- und Rufnummernverwaltung aufwendiger machen. SQLite ist für die lokale Version geeignet. Für mehrere Serverprozesse sind PostgreSQL, Transaktionssperren, Migrationen und zusätzliche Datenbankregeln erforderlich. Die Datenbank der Referenz bleibt unabhängig.

Eine einzige WhatsApp-Nummer der SaaS kann Inhabernachrichten unter der eigenen SaaS-Marke empfangen. Das ist von einer WhatsApp-Nummer im Namen jedes Kundenbetriebs zu trennen. Letzteres benötigt einen anderen Provider-Onboardingpfad. Details stehen in [Integrationen](integrations.md).
