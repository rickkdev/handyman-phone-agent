# Integrationen und Freigabeplan

Historical provider observations follow. For the current implementation and remaining live gates, see [verification](verification.md) and [production checklist](production-checklist.md). The delivery worker, opt-in, retry, and recovery code was implemented on 7 December; the historical statements that it is absent are superseded.

Stand 3. Dezember 2026. Diese Datei trennt beobachtete Kontoeigenschaften, offizielle Anforderungen und noch offene Tests. Die lokale Anwendung ist nicht an eine produktive Telefon- oder WhatsApp-Rufnummer angeschlossen.

## Nur lesend verifizierte Kontoeigenschaften

`node scripts/provider-audit.mjs` prüft die Referenzdaten mit GET-Anfragen. Das Skript gibt weder Zugangsdaten noch vollständige Rufnummern, Kontokennungen oder Webhook-Adressen aus. Es prüft anschließend, dass die Referenz-`.env` unverändert ist.

| Prüfung | Beobachtung |
| --- | --- |
| Twilio-Konto | HTTP 200, Typ `Full`, Status `active` |
| Bestehende Referenznummer | Im Twilio-Konto gefunden, lokale US-Nummer, derzeit `in-use` |
| Fähigkeiten | Voice, SMS und MMS laut IncomingPhoneNumbers-API aktiviert |
| Vorhandene Telefonie | Voice-Webhook konfiguriert; kein SIP-Trunk und keine Voice-Application an der Nummer |
| Vapi | HTTP 200, Provider `twilio`, identische Rufnummer, Server konfiguriert; kein gespeicherter Assistent, Workflow oder Squad zugewiesen |
| WhatsApp Senders v2 | HTTP 200, leere Senderliste, keine weitere Seite. Die Referenznummer ist in diesem Twilio-Konto nicht als WhatsApp-Sender registriert. |
| Referenz-`.env` | Vorheriger und nachheriger SHA-256 stimmen überein |

Die Länderzuordnung verwendet nur den kostenlosen Basic Lookup ohne zusätzliche Datenpakete. Twilio dokumentiert [Basic Lookup](https://www.twilio.com/docs/lookup/quickstart) als kostenlos. Die konkrete Nummer bleibt ausschließlich im Serverkontext. Die Senderprüfung verwendet die aktuelle [Senders API v2](https://www.twilio.com/docs/whatsapp/api/senders), nicht die seit September 2026 abgelöste v1.

Der angemeldete Twilio-Browser zeigte auf der WhatsApp-Senderseite "Get started with WhatsApp". Die Seite nennt Facebook-Konto und Business Manager als Voraussetzungen und verweist Anbieter für andere Unternehmen an den Tech Provider-Pfad. Der Einrichtungsbutton wurde nicht betätigt. Nach der Anmeldung im Meta-Browser führten die Unternehmenseinstellungen zu "Create your business portfolio in Business Manager" mit Feldern für Unternehmensname, Name und Geschäfts-E-Mail. Das Formular wurde nicht abgeschickt. Diese beobachtete Ansicht belegt weder vorhandene nutzbare WhatsApp-Assets noch deren Verifizierung. Sie schließt andere Portfolios mit einer anderen Auswahl oder Berechtigung nicht aus.

Eine leere Twilio-Senderliste beweist nicht, dass die Nummer nirgendwo in einer WhatsApp-App oder bei einem anderen Anbieter registriert ist. Meta Business Portfolio, WhatsApp-Assets, Administratorrechte, Verifizierung und etwaige frühere Registrierungen bleiben offen.

## Zugangsdaten und fehlende Einrichtung

Der neue Server liest ausschließlich `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET`, `VAPI_API_KEY`, `ELEVENLABS_API_KEY` und das optionale `ELEVENLABS_VOICE_ID` aus der Referenz. `REFERENCE_ENV_PATH` kann den Serverpfad ändern. Die Werte werden weder kopiert noch an den Browser ausgeliefert. Für die nur lesend geprüften Twilio- und Vapi-Zugriffe fehlt kein Credential. `ELEVENLABS_API_KEY` ist vorhanden. `ELEVENLABS_VOICE_ID` ist optional, weil die Referenzstimme als Vorgabe erhalten bleibt.

Die fehlenden Voraussetzungen sind zurzeit keine erneut einzufügenden API-Schlüssel. Es fehlen eine freigegebene WhatsApp-Senderregistrierung, der geprüfte Meta-Zugang und ein veröffentlichter stabiler HTTPS-Endpunkt. `APP_PUBLIC_ORIGIN` muss vor einer externen Webhook-Konfiguration auf den exakten vertrauenswürdigen Ursprung gesetzt werden. `ENABLE_WHATSAPP_WEBHOOK=1` schaltet den ansonsten deaktivierten Eingang gezielt ein. Zusätzlich bindet `WHATSAPP_SENDER_NUMBER` die ausdrücklich freigegebene SaaS-WhatsApp-Nummer im E.164-Format. Ohne diese eigene Zuordnung bleibt der Eingang deaktiviert. Diese Werte sind Konfiguration, keine Geheimnisse.

Der eingehende Vapi-Schlüssel wird für dieses Projekt unter `.local/webhook-secret` neu erzeugt. Er ist nicht der Schlüssel der Referenz. `APP_DATA_DIR` wählt das lokale Datenverzeichnis, `PORT` standardmäßig 8791. Für die lokale Version werden keine Meta-API-Tokens und keine externen Kalender-Credentials benötigt. Ein späterer Tech Provider-Ausbau muss seine dann tatsächlich verwendeten Meta-App-Credentials getrennt dokumentieren.

Der produktive WhatsApp-Versand ist in dieser Version nicht implementiert oder eingeschaltet. Zustellaufträge bleiben sichtbar gesperrt. Vor einer Versandfreigabe sind Senderzuordnung, Vorlagenauswahl, Versandprozess und Wiederholungsstrategie vollständig zu implementieren und zu prüfen.

## Eignung der bestehenden Nummer

Twilio unterstützt lokale Nummern für WhatsApp. Die vorhandene Nummer ist deshalb grundsätzlich ein Registrierungskandidat. Die endgültige Freigabe erfolgt im offiziellen Onboarding. Ihre aktuelle Voice- und SMS-Fähigkeit allein ist kein Registrierungserfolg. Siehe [Twilio-Nummerntypen](https://help.twilio.com/articles/360026678054).

Meta bestätigt, dass eine für Cloud API registrierte Nummer weiterhin für normale Anrufe und SMS verwendet werden kann. Die WhatsApp-Registrierung ersetzt also grundsätzlich nicht die normale Telefonleitung. Anforderungen sind Besitz der Nummer, internationale Nummernform und Empfang von SMS oder Sprachanrufen. Bereits vorhandene WhatsApp-Nutzung muss gesondert behandelt werden. Ein Verifizierungs-PIN gehört zur Registrierung. Siehe [Meta Business phone numbers](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/phone-numbers).

Die Referenznummer kann SMS empfangen. Der bevorzugte Pfad ist daher SMS-OTP im Twilio Self Sign-up. Bei Twilio-Voice-only-Nummern beschreibt Twilio einen temporären Voice-Webhook zur OTP-Zustellung. Das würde den bestehenden KI-Empfang unterbrechen und ist hier nicht freigegeben. Bei ausbleibender SMS wird zuerst untersucht, statt automatisch die Voice-Konfiguration zu ändern. Siehe [Twilio Self Sign-up](https://www.twilio.com/docs/whatsapp/self-sign-up).

Fortgesetzte normale Voice-Rezeption ist offiziell möglich. Sie wurde mit dieser konkreten Nummer nach einer WhatsApp-Registrierung nicht getestet, weil keine Registrierung erlaubt wurde. WhatsApp Business Calling ist ein separates Produkt und kein erforderlicher Teil dieses Projekts. Die Einschränkungen für ausgehende WhatsApp-Anrufe mit US-Sendern betreffen nicht den vorhandenen normalen PSTN-Empfang. Siehe [WhatsApp Business Calling](https://www.twilio.com/docs/voice/whatsapp-business-calling).

## Offizieller Produktionspfad

Für eine eigene SaaS-WhatsApp-Nummer zur Kommunikation mit Betriebsinhabern ist die SaaS die versendende Marke. Der Betreiber kann den offiziellen Twilio Self Sign-up für diese Marke verwenden. Er benötigt den Twilio-Zugang, ein Meta Business Portfolio mit vollständigen Administratorrechten, korrekte Unternehmensdaten, einen passenden Anzeigenamen und die erforderliche Meta-Verifizierung. Das bestehende Full-Konto erfüllt die Kontotypprüfung. Seine Meta-Verifizierung wurde noch nicht festgestellt.

Wenn später jeder Kundenbetrieb einen WhatsApp-Sender unter seiner eigenen Marke erhalten soll, benötigt die SaaS den [Twilio Tech Provider program](https://www.twilio.com/docs/whatsapp/isv/tech-provider-program). Dazu gehören eine genehmigte Meta-App, die Partnerverbindung mit Twilio, Embedded Signup und die Zuordnung von Kundenassets. Twilio beschreibt [einen Subaccount je Kunde](https://www.twilio.com/docs/whatsapp/isv/tech-provider-program/integration-guide). Dieser Ausbau ist nicht mit der lokalen Inhabersimulation erledigt.

Meta führt aktuell Embedded Signup v4. Die Versionen v2 und v3 sind laut Dokumentation seit 15. Oktober 2026 abgelöst. Die Kontostruktur wird derzeit in WhatsApp account und Messaging account aufgeteilt. Die vorhandenen `waba_id`-Werte bleiben kompatibel. Ein späterer kundenspezifischer Signup muss deshalb gegen die dann aktuelle v4- und Twilio-Partnerdokumentation implementiert werden. Zugriffsberechtigungen und serverseitiger Tokentausch gehören dazu. Siehe [Meta Embedded Signup](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/overview).

## Sandbox ist keine Produktionsfreigabe

Die Twilio-Sandbox verwendet eine gemeinsame Testnummer. Nur Teilnehmer, die genau dieser Sandbox beigetreten sind, sind erreichbar. Der Beitritt ist nach drei Tagen zu erneuern. Eigene Vorlagen werden dort nicht unterstützt. Twilio bezeichnet sie ausdrücklich als Testumgebung. Die aktuelle Dokumentation unterscheidet Legacy Console Sandbox und die Testumgebung neuer Trial-Konten. Hier wurde weder eine Sandbox aktiviert noch ein Teilnehmerbeitrag oder eine Testnachricht gesendet. Siehe [Twilio Sandbox](https://www.twilio.com/docs/whatsapp/sandbox).

Die lokale WhatsApp-Simulation ist vollständig von dieser echten Sandbox getrennt. Sie nutzt dieselben internen Geschäftsdaten, erzeugt aber keine Twilio-Nachrichten. Ein Test dieses Simulators belegt keinen Empfang oder Versand über WhatsApp.

## Nachrichtenberechtigungen und Zustellung

Eine Inhaber-Verknüpfung braucht eine authentifizierte Dashboard-Sitzung, einen einmaligen ablaufenden Code und eine signaturgeprüfte Nachricht vom zu verknüpfenden WhatsApp-Konto. Die bekannte Telefonnummer allein reicht nicht. Unbekannte Absender erhalten keinen Zugriff auf Betriebsdaten. Die WhatsApp-Nachrichten des Inhabers und Telefongespräche der Anrufer bleiben getrennt.

Für proaktive Zusammenfassungen benötigt die SaaS dokumentiertes Opt-in des Empfängers. Ein Widerruf stoppt weitere Benachrichtigungen. Das Opt-in ersetzt nicht die Prüfung des Nachrichtenfensters. Automatisierte Antworten müssen einen klaren Weg zu menschlicher Unterstützung anbieten. Siehe [WhatsApp Business Messaging Policy](https://whatsappbusiness.com/policy/).

Freie Antworten sind innerhalb von 24 Stunden nach der letzten eingehenden Nachricht möglich. Außerhalb dieses Fensters ist eine genehmigte Vorlage erforderlich. Für eine Anrufzusammenfassung an den Inhaber ist deshalb vor Versand das Inhaberfenster zu prüfen, unabhängig vom Zeitpunkt des Telefonanrufs. Siehe [Twilio Kundenservicefenster](https://www.twilio.com/docs/whatsapp/key-concepts).

Außerhalb des Fensters müssen Vorlagen mit `ContentSid` und gegebenenfalls `ContentVariables` versendet werden. Vorlagentext im Feld `Body` reicht seit April 2025 nicht. Fehler 63016 zeigt unter anderem ein geschlossenes Fenster oder falsche Vorlagennutzung. Siehe [Twilio Fehler 63016](https://www.twilio.com/docs/api/errors/63016).

Ein Versandauftrag darf erst nach Providerannahme `queued`, nach Versand `sent` und nach Zustellbestätigung `delivered` heißen. `read` ist ein eigener Status. `failed` und `undelivered` müssen mit Fehlercode sichtbar bleiben. Signaturgeprüfte Statuscallbacks müssen idempotent verarbeitet werden. Wiederholungen dürfen keine zweite Nachricht erzeugen. Permanente Ablehnungen oder fehlendes Opt-in dürfen keinen automatischen erneuten Versand auslösen. Siehe [Twilio Zustellstatus](https://www.twilio.com/docs/messaging/guides/track-outbound-message-status).

## Konkreter sicherer Einrichtungsablauf

1. Im angemeldeten Twilio-Browser die aktive Nummer und die WhatsApp-Senderseite prüfen. Im Meta-Browser Business Portfolio, Administratorrechte, Unternehmensverifizierung und vorhandene WhatsApp-Assets lesen.
2. Entscheiden, ob die bestehende US-Referenznummer als SaaS-Inhaberkanal verwendet werden soll. Sie wird nicht automatisch KI-Ziel eines Kundenbetriebs. Für deutsche Rufumleitungen zuerst Tarife und internationale Sperren prüfen.
3. Bestehende Twilio-Voice-, SMS- und Vapi-Konfiguration lokal geschützt für eine Rücknahme sichern. Keine Zugangsdaten in Dokumentation aufnehmen. Die spätere Änderung muss genau benennen, welche Ressource betroffen ist.
4. Vor jeder Registrierung oder Migration ausdrückliche Freigabe für genau diese Nummer einholen. Danach Self Sign-up für die eigene SaaS-Marke starten. SMS-Verifizierung wählen. OTP nur über sichere Secret-Eingabe oder direkt im Providerbrowser eingeben.
5. Wenn eine Voice-Umleitung für OTP erforderlich wird, zunächst einen konkreten Wartungs- und Rücknahmeplan vorlegen. Erst nach Freigabe die Voice-Konfiguration vorübergehend ändern und unmittelbar wiederherstellen.
6. Einen stabilen HTTPS-Webhook für die neue Anwendung vorbereiten. Signaturen mit der exakten öffentlichen URL validieren. Erst nach eigener Freigabe veröffentlichen und die WhatsApp-Ressource konfigurieren. Den vorhandenen Vapi-Webhook nicht umstellen.
7. Mit gesonderter Freigabe einen Inhaber als Testempfänger verknüpfen, Opt-in dokumentieren und eine echte eingehende Textnachricht sowie eine Sprachnachricht verarbeiten.
8. Mit gesonderter Versandfreigabe Antwort, Zusammenfassung, genehmigte Vorlage außerhalb des Fensters, Fehlerzustellung und Widerruf testen. Erst danach Produktionsbereitschaft feststellen.

## Noch notwendige echte Tests

Telefonie benötigt die ausdrückliche Freigabe für eine separate zugewiesene KI-Zielnummer und deren Providerkonfiguration. Danach sind Anruf an die Geschäftsnummer, normales Abheben vor Weiterleitung, unbeantwortete Weiterleitung mit tatsächlicher Verzögerung, KI-Vorstellung, Mandantenzuordnung, Rufnummernanzeige, Zusammenfassung, Rückrufanfrage und Rücknahme zu prüfen. Besetzt- und Nichterreichbarkeitsregeln sind getrennte Tests. Ein direkter Anruf auf das KI-Ziel bestätigt keine Rufumleitung.

WhatsApp benötigt Anmeldung im Providerbrowser, Senderregistrierung oder freigegebene Sandbox, HTTPS-Webhook, echte signierte Zustellung, sichere Inhaberverknüpfung, Text und Audio, freigegebenen Versand, Vorlagenfreigabe und Statuscallbacks. Die Parallelverwendung mit normalem Voice-Empfang muss nach einer Registrierung mit zwei getrennten Tests geprüft werden. Ohne diese Tests ist die Integration vorbereitet, aber nicht produktionsbereit.

Ein externer Kalender ist nicht verbunden. Die lokale Verfügbarkeit stammt aus dem internen Kalender. OAuth-Registrierung, minimal nötige Kalenderberechtigungen, Synchronisierung und Konflikttests bleiben eine eigene Integration.

## Weitere Produktionsvoraussetzungen

Kunden melden sich über Clerk mit ihrer eingeladenen und bestätigten E-Mail-Adresse sowie einem Passwort an. Der Betreiber öffnet /admin und meldet sich mit der in ADMIN_EMAIL konfigurierten, bestätigten Clerk-Adresse an. Der Server prüft diese Adresse vor dem Erteilen der Betreiberrolle. Vor einem Produktionseinsatz braucht Clerk eine eigene Produktionsinstanz und Produktionsschlüssel. Ein Retentions- und Löschprozess für die lokalen Daten und Providerartefakte muss vor Kundennutzung festgelegt und implementiert werden.

Der vorbereitete WhatsApp-Audioeingang verlangt einen verknüpften signierten Absender und eine ausdrückliche Freigabe zur Übermittlung an ElevenLabs. "Sprachnachrichten erlauben" und "Sprachnachrichten widerrufen" ändern diese Freigabe. Die resultierenden Informationen bleiben ein prüfbarer Entwurf. Zulässige Medienhosts und tatsächliche Weiterleitungen des Twilio-Medien-CDN müssen noch mit echten Medien geprüft werden. Der optionale Onboarding-Anruf speichert eine Einwilligungsanfrage mit gesperrtem Ausführungsstatus und startet keinen Anruf.

## Tatsächliche Adapterprüfungen

Am 03.12.2026 wurde der neue isolierte Vapi-Chat-Adapter ausschließlich mit fiktiven Betriebsangaben angesprochen. Vapi lehnte mit HTTP 402 wegen einer Konto-/Zahlungsvoraussetzung ab. Es wurde weder ein Profil geändert noch etwas gekauft. Eine erfolgreiche echte KI-Auswertung ist offen. Lokale Fixtures prüfen gültige und ungültige Antworten, Widersprüche, Versionskonflikte und die Bereinigung nur neu angelegter Chats.

Eine synthetische Sprachdatei wurde mit den vorhandenen ElevenLabs-Zugangsdaten erfolgreich transkribiert. Das belegt echte Audioübertragung und Verarbeitung, keine realen WhatsApp-Medien und keine Bewertung der deutschen Telefonstimme. Audioübertragung und zusätzliche Textübertragung an Vapi benötigen getrennte Zustimmungen. Vapi-Chatdaten werden nach Auswertung bereinigt, API-Logs beim Anbieter sind davon getrennt.
