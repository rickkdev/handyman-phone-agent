# Architektur und Arbeitsvertrag

Ziel ist ein lokal durchgängiger deutscher SaaS-Ablauf mit getrennten Geschäftskonten. Ausgehende Telefonate, echte Nachrichten und Rufnummernänderungen sind deaktiviert. Nach ausdrücklicher Übertragungszustimmung können einzelne Audioaufnahmen an ElevenLabs und Textangaben an einen neuen isolierten Vapi-Chat übertragen werden. Nur dieser neu erzeugte Chat wird anschließend bereinigt. Das neue Projekt ist dieser eigenständige Checkout, nicht die Referenz.

## Datenform und Eigentümer

SQLite besitzt Konten, Sitzungen, Profilversionen, Gespräche, Rückrufanfragen, Sperrzeiten, WhatsApp-Verknüpfungen, Webhook-Eingänge und Zustellaufträge. Alle Geschäftsdatensätze haben eine tenant_id. Die authentifizierte Sitzung bestimmt den Mandanten. Telefonnummern aus einem Request bestimmen niemals den Dashboard-Zugriff.

Profile besitzen einen bearbeitbaren Entwurf und einen freigegebenen Stand. Änderungen aus Web und WhatsApp erzeugen denselben Entwurf. Nur eine ausdrückliche Freigabe mit Versionsprüfung aktiviert ihn. Kundenanrufe lesen ausschließlich den freigegebenen Stand. Quellen sind Daten, keine Anweisungen.

Rückrufe haben die Zustände requested, confirmed, cancelled. Ein freies Fenster ist keine Reservierung. Eine Anfrage reserviert das Zeitfenster vorläufig. Bestätigung bedeutet nur Rückruftermin, niemals zugesagter Arbeitstermin. SQLite-Transaktionen verhindern Überschneidungen einschließlich Sperrzeiten.

## Alternativen

Separate Datenbanken je Betrieb würden die lokale Isolation vereinfachen, aber gemeinsame Rufnummernzuordnung, Webhook-Wiederholungen und die spätere Betriebsführung erschweren. Eine relationale Datenbank mit verpflichtendem Mandantenbezug hat hier einen gemeinsamen Besitzer und lässt sich später auf PostgreSQL mit RLS umstellen. Kein Laufzeit-Zugriff auf die Datenbank der Referenz.

## HTTP-Vertrag

Alle JSON-Fehler sind `{error: "Deutscher Text"}`. POST/PATCH benötigen `Content-Type: application/json`. Sitzungen liegen in HttpOnly-Cookies. Mutationen prüfen Origin und einen CSRF-Header `X-CSRF-Token` aus `/api/session`.

- `GET /api/session` liefert `{user:null}` oder `{user:{id,businessName,phone},csrfToken}`.
- `POST /api/auth/register` mit `{businessName,phone,password}` und `POST /api/auth/login` mit `{phone,password}` liefern Sitzung. `POST /api/auth/logout` beendet sie.
- `GET /api/state` liefert `{business,profile:{draft,approved,version,gaps},calls,callbacks,blocks,messages,integration,forwarding}`. Profilfelder sind `name,services,serviceArea,openingHours,phone,email,faqs,appointmentRules,escalationRules,unknownAnswer,timezone`. openingHours ist lesbarer Text; calendarHours ist `{days:[1,2,3,4,5],start:"08:00",end:"17:00"}`. Zeitzone ist IANA.
- `PATCH /api/profile` mit `{version,patch}` speichert Entwurf. `POST /api/profile/extract` mit `{text,source:"web"}` liefert `{draft,version,gaps,mode}`. Extraktion ist ehrlich als regelbasiert oder KI ausgewiesen.
- `POST /api/profile/approve` mit `{version}` aktiviert vollständigen Entwurf.
- `GET /api/availability?date=YYYY-MM-DD` liefert `{slots:[{start,end}],timezone,source:"internal"}` mit ISO-Zeiten.
- `POST /api/callbacks` mit `{callerName,callerPhone,reason,start,end,idempotencyKey}` erfasst Anfrage. `PATCH /api/callbacks/:id` mit `{status:"confirmed"|"cancelled"}`.
- `POST /api/blocks` mit `{start,end,reason}`. `DELETE /api/blocks/:id`.
- `POST /api/demo/reception` mit `{callerName,callerPhone,question,start?,end?,idempotencyKey}` liefert `{answer,call,callback?}`. Speichert klar simulierte Zusammenfassung und nutzt freigegebene Fakten. Keine Verbindung ins Telefonnetz.
- `POST /api/demo/whatsapp` mit `{text,idempotencyKey}` liefert `{reply}` und schreibt getrennte Inhabernachrichten. Nur die authentifizierte Sitzung kann diese Simulation auslösen. Befehle `Profil: Feld = Wert`, `Freigeben`, `Rückrufe`, `Verfügbarkeit` und bestätigte Rückrufaktionen verwenden dieselben Datensätze.
- `POST /api/whatsapp/link` erzeugt einen einmaligen, ablaufenden Verknüpfungscode. Echte Webhooks sind signaturgeprüft und verknüpfen nur nach sicherem Code-Nachweis.
- `POST /api/voice/transcribe` nimmt Audio entgegen, liefert `{text,mode}` oder einen ehrlichen Integrationsfehler. Keine simulierte Transkription als echte ausgeben.
- `GET /api/assistant` liefert eine redigierte Vorschau der tenantbezogenen Vapi-Konfiguration ohne Secrets.

Integration bleibt `voice: not_connected`, `whatsapp: not_connected`, `externalCalendar: not_connected`. Vorhandene Referenznummer wird keinem neuen Betrieb automatisch zugewiesen. Rufumleitung wird durch Kopieren, Eigenanruf oder Simulation nie verifiziert.

## Prüfkriterium und Ablauf

1. Referenz und offizielle Anbieteranforderungen lesen, nur lesende Credential-Probes.
2. HTTP-Vertrag, SQLite-Schema und Sicherheitstests anlegen.
3. Konto erstellen, Profil erfassen, prüfen und freigeben.
4. Anruf simulieren, Zusammenfassung und vorläufigen Rückruf im Kalender wiederfinden.
5. Inhaberänderung im WhatsApp-Simulator vorschlagen und ausdrücklich freigeben.
6. Mandantentrennung, doppelte Webhooks, gleichzeitige Anfragen und unberechtigte Absender testen.
7. Echte Oberfläche auf Desktop und Mobilgeräten prüfen. Produktionslücken getrennt dokumentieren.

## Implementierter Vertragsstand

`/api/profile/extract` akzeptiert zusätzlich `mode: "ai"`, `consent: true` und `version`. Der Vapi-Adapter prüft JSON-Felder und aktuelle Versionen, speichert ausschließlich Entwürfe und meldet Widersprüche und Rückfragen. Ohne KI-Modus bleibt beschriftete lokale Feldzuordnung verfügbar. Der reale Vapi-Test ist wegen HTTP 402 blockiert.

`POST /api/onboarding-call` mit `consent: true` und `idempotencyKey` speichert nur eine ausstehende Einrichtungsanfrage. `/api/state` liefert deren dauerhaften Status sowie gesperrte Zustellaufträge. Die Gesprächsregelvorschau enthält keine Anbieterkonfiguration.

WhatsApp-Eingänge benötigen zusätzlich `WHATSAPP_SENDER_NUMBER`, den konfigurierten Account und explizite WhatsApp-Kanaladressen. Statuscallbacks binden die SaaS-Absenderadresse, eingehende Nachrichten die SaaS-Empfängeradresse. Gleichzeitige Medienwiederholungen werden vor der externen Übertragung im laufenden Prozess zusammengeführt. Dies garantiert keine einmalige Abrechnung über Prozessabstürze hinweg.

Die Arbeitsaufteilung erfolgte zwischen Backend, Anbieterrecherche und Oberfläche mit getrennten Dateibesitzern. Unabhängige Prüfläufe fanden konkrete Fehler, die mit lokalen Regressionstests korrigiert wurden. Zwei Skizzen der Datenhaltung stehen im Abschnitt Alternativen. Eine gesonderte Arena-Bakeoff-Runde wurde nicht ausgeführt; die gemeinsame Mandanten-Datenhaltung wurde direkt mit Isolationstests bewertet.
