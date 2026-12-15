# Native App API (Version 1)

Das separate Repository `../akribos-app` enthält den Flutter-Client für Android und iOS.
Die App verwendet die normalen, widerrufbaren Akribos-Sitzungen. Es gibt keinen eingebauten
API-Schlüssel, keine zusätzliche globale Berechtigung und keine Änderung an `resources.api_enabled`.
Leserechte entsprechen den internen Reader-Endpunkten.

## Öffentlicher Zugriff auf akribos.de

Die öffentliche Produktionsbasis der App-API ist **`https://akribos.de/api/app`**. In der Flutter-App
wird als Server **`https://akribos.de`** verwendet. Öffentliche Bibeltexte, verfügbare Werke, Suche und
öffentliche Hilfeseiten funktionieren ohne Registrierung, Sitzungscookie oder API-Schlüssel.
`x-akribos-app: 1` bezeichnet lediglich die Protokollversion und ist kein Geheimnis.

Diese Anfragen benötigen weder `Authorization` noch einen zuvor angelegten Schlüssel:

```sh
curl --fail-with-body --silent --show-error \
  -H 'x-akribos-app: 1' \
  -H 'Origin: https://akribos.de' \
  'https://akribos.de/api/app/bootstrap'

curl --fail-with-body --silent --show-error --get \
  -H 'x-akribos-app: 1' \
  -H 'Origin: https://akribos.de' \
  --data-urlencode 'path=/Joh1' \
  'https://akribos.de/api/app/page'
```

Der Bootstrap liefert `type: "success"`, `data.protocolVersion: 1` und bei Gästen `data.user: null`.
Eine Lesestelle kann zunächst einen kanonischen `redirect`-Umschlag liefern; dessen lokalen
`location`-Wert lädt der Client erneut über `/api/app/page?path=…`.

Persönliche Notizen, Sammlungen, Markierungen und Arbeitsbereiche benötigen die normale
Kontoanmeldung mit Passwort oder E-Mail-Code und den daraus erzeugten Sitzungscookie. Ohne Sitzung
antworten geschützte App-Seiten mit dem lokalen Anmelde-Redirect; geschützte JSON-Endpunkte wie
`/api/documents` liefern HTTP 401. Weder der Versions-/Origin-Header noch ein mitgesendeter API-Key
erteilt Kontorechte. Private Ressourcen bleiben zusätzlich an die aktuellen Kontofreigaben gebunden.
Die getrennte Schnittstelle `/api/v1` und deren API-Key-/Lizenzregeln bleiben unverändert.

| Endpunkt                                         | Aufgabe                                                                                 |
| ------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `GET /api/app/bootstrap`                         | Layout, sichere Sitzungsidentität, Werke, 66 Bücher, Einstellungen und Nutzernavigation |
| `GET /api/app/page?path=/notes`                  | Bestehenden serverseitigen Seitenzustand als JSON laden                                 |
| `POST /api/app/action?path=/notes&action=create` | Eine ausdrücklich freigegebene bestehende Formularaktion ausführen                      |

Alle Anfragen tragen `x-akribos-app: 1`. Native Clients senden den tatsächlichen Server-Origin,
bei Produktion also `Origin: https://akribos.de`, insbesondere für Multipart, damit SvelteKits
bestehender CSRF-Schutz erhalten bleibt. Der Wert enthält keinen Pfad und keinen abschließenden Slash.
Ein nativer HTTPS-Client benötigt keine CORS-Freigabe; fremde Browser-Origins bleiben abgewiesen.
Cookies werden nach Domain/Pfad/Secure/Expiry behandelt; eine fremde Origin darf nie Sitzungscookies
erhalten.
Der Header ist keine Authentifizierung. API-Schlüssel werden nicht in Sitzungskonten umgedeutet.

```json
{ "fields": { "kind": "note", "title": "Meine Notiz", "tagPaths": ["Studium/Johannes"] } }
```

Formularwerte sind Strings oder Stringlisten. Dateiimporte verwenden `multipart/form-data` mit
den ursprünglichen Feldnamen. Die Größenbegrenzungen werden vor der Formularauswertung geprüft.
Private Dokumentimporte prüfen die Sitzung bereits vor dem Einlesen des größeren Anfragekörpers.
Antworten verwenden ein stabiles JSON-Format:

```json
{ "type": "success", "status": 200, "data": {} }
{ "type": "failure", "status": 409, "data": { "error": "conflict" } }
{ "type": "redirect", "status": 303, "location": "/notes/UUID" }
```

Ein Redirect-Umschlag hat HTTP 200; seine ursprüngliche Redirect-Art steht in `status`. Clients
öffnen `location` ausdrücklich und wiederholen niemals den vorigen POST. Fehler behalten den
passenden HTTP-Status. Datumswerte werden als ISO-Zeichenfolgen serialisiert. Erfolgreiche Seiten
enthalten `_path` mit der angefragten kanonischen Route einschließlich Query.

## Gemeinsame Regeln

`src/lib/server/app/routes.ts` ist die geschlossene Liste von Routen und Aktionsnamen. Der Adapter
übernimmt ursprüngliche URL, Parameter, Route und Formularfelder; er erfindet keine zweite Fassung
der Geschäftsregeln. Neue Serveraktionen brauchen eine bewusste Ergänzung des Protokolls und der
nativen Oberfläche. Änderungen an gelieferten Feldern müssen mit dem Client abgestimmt werden.
Verwaltung, Ressourcenimport und reine Adminaktionen sind ausgeschlossen, auch wenn das
angemeldete Konto Administrator ist. Die Hilfe verwendet die normale Nutzerzielgruppe. Bestehende
Eigentums- und Mitgliedschaftsprüfungen gelten weiterhin, auch für Administratoren.

Für Gäste liefert `/api/app/page?path=/` weiterhin einen Reader-Redirect zu `/Joh1`. Das App-Protokoll
v1 liefert Themen mit Anleitungsanzahl sowie Artikeldaten mit `article`, `headings`, `guides` und
`topics`. Im Browser stehen die ausführlichen Anleitungen gesammelt auf der jeweiligen Themenseite.

Die aktuelle App sendet `x-akribos-reader-mode: local` zusätzlich zu `x-akribos-app: 1`.
Der Adapter setzt dafür anfragebezogen `locals.localReader`; kein Header erteilt Leserechte.
Bootstrap und Layout übernehmen weder Konto-, Session- noch Cookie-Arbeitsbereiche und liefern
keine benannten Ansichten. Neue lokale Ansichten beginnen mit der ersten verfügbaren Bibel.
Die App speichert ihre URL-Snapshots verschlüsselt pro Installation, Server und Konto. Gasttabs
sind getrennt; ein anderes Gerät hat eine eigene Auswahl.

Reader-GETs und Strukturaktionen bleiben im lokalen Modus unabhängig vom Snapshot und von
mitgesendeten alten Versionsfeldern ohne Workspace-/Lesestellen-Cookie-Schreibzugriffe. Aktionen
validieren weiterhin Ressourcen, Gruppen und Referenzen und liefern den neuen URL-Snapshot als
`detached` zurück. Die App verwendet keine Named-Workspace-IDs oder -Versionen und ruft weder
View noch Follow auf. Workspace-Seiten sind im App-Adapter mit 404, die entsprechenden REST-
Endpunkte für angemeldete lokale Clients mit 403 gesperrt. Webclients und ältere Appclients ohne
die explizite Headerkombination behalten den bisherigen versionierten Serververtrag.

Dokumentänderungen verlangen weiterhin eine positive aktuelle `revision`. Der Client serialisiert
Speichern, erhält Konfliktentwürfe und wartet vor Navigation auf ausstehende Änderungen.
Ein GET konsumiert keinen Anmelde- oder Einladungstoken.

Für die Code-Anmeldung wird nur der native Challenge-Cookie umbenannt: `app-email-login`, HttpOnly,
Pfad `/api/app`. Die bestehende Anmeldelogik sieht ihn als `email-login`. Webanmeldung und native
Anmeldung beeinflussen ihre Challenge-Cookies nicht gegenseitig. Der Sitzungscookie bleibt derselbe.

Jede Protokollantwort setzt `private, no-store`, `Vary: Cookie` und `noindex, nofollow`. Es gibt kein
offenes CORS, keinen frei wählbaren Upstream und keine Umgehung der öffentlichen API-Lizenzgrenze.

## Bestehende JSON- und Binärschnittstellen

Kapitel, Suche, Strong und Dokument-Autosave verwenden weiterhin
`/api/reader/*`, `/api/strong/*` und `/api/documents/*`. Datei-Exporte und Anhänge behalten ihre
bisherigen Adressen. Backupverwaltung und
Ressourcenimport bleiben ausschließlich Funktionen der Webverwaltung.

## Prüfung und Betrieb

`src/lib/server/app/adapter.spec.ts` prüft Allowlist, Origins, Adminschutz, Cookie-Übersetzung,
Antworten und Formulargrenzen. `e2e/app-api.e2e.ts` prüft gegen eine eigene Datenbank echte
Anmeldung, Rollen, private Dokumente, Erstellen, Speichern, Konflikte, Multipart und Abmeldung.
`src/lib/server/app/local-reader.spec.ts` prüft die echte Adapter-/Reader-Kette einschließlich
fehlender oder identischer Snapshots, Strukturaktionen, gefälschter Versionsfelder und
verbotener Workspace-Endpunkte auf vollständig ausbleibende Workspace-Schreibzugriffe.
Zusätzlich gelten die vorhandenen Authentifizierungs- und Ressourcenberechtigungstests.

Die neuen Endpunkte müssen mit dem regulären Backend-Image bereitgestellt sein, bevor die App den
Produktionsserver verwenden kann. Es sind keine zusätzliche Datenbankmigration, kein neuer Dienst,
kein API-Key und keine CORS-Ausnahme erforderlich. Die bestehende Produktionskonfiguration muss
`ORIGIN=https://akribos.de` an den Node-Adapter übergeben; die Proxy-Konfiguration muss diesen
öffentlichen Ursprung erhalten. So stimmen native Origin-Header, Secure-Cookies und der vorhandene
CSRF-Schutz überein.

Nach dem Deployment prüft das erste obige `curl`-Beispiel den öffentlichen Protokolleinstieg. Es muss
direkt HTTP 200 mit dem beschriebenen JSON liefern. Ein HTTP-Redirect nach `/search?q=api…` bedeutet,
dass noch ein älterer Server ohne App-Routen antwortet. Die allgemeine Bereitschaftsprüfung bleibt
`GET /healthz`; `/api/ready` ist kein Akribos-Endpunkt. Konto-/Schreibtests ergänzen diesen Gastzugriff.
Gerätesignierung und verifizierte HTTPS-App-Links benötigen unabhängig vom Backend die tatsächlichen
Android-/Apple-Signieridentitäten.

## Betriebssystem-Links

Die Android-App registriert `http://akribos.de` und `https://akribos.de` mit `autoVerify`.
Eingehende HTTP-Adressen werden in der App auf denselben HTTPS-Origin normalisiert;
API-Anfragen bleiben verschlüsselt. Die Domainbestätigung liegt versioniert unter
`static/.well-known/assetlinks.json`. Sie enthält die öffentlichen Zertifikatskennungen
der direkt ausgelieferten und der von Google Play signierten APK (`de.akribos.app`),
keine Zugangsdaten und keinen privaten Schlüssel.
Ihre Veröffentlichung setzt ein Backend-Deployment voraus. Android muss die Datei anschließend
mit HTTP 200 und `Content-Type: application/json` ohne Redirect oder Anmeldung abrufen können.
Eine passende Manifestregistrierung allein bestätigt noch nicht die Domain.

Nach Installation kann die Verifizierung auf einem Android-Testgerät geprüft werden:

```sh
adb shell pm verify-app-links --re-verify de.akribos.app
adb shell pm get-app-links de.akribos.app
adb shell am start -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d 'https://akribos.de/Joh3,16'
```

Die letzte Prüfung muss ohne expliziten Paketnamen erfolgen: Ein erzwungener Start mit
Paketnamen belegt nur den App-Eingang, nicht die Betriebssystem-Zuordnung. Die Verifizierung
ist asynchron; benutzerspezifische Standard-App-Einstellungen können die Auswahl beeinflussen.
Der Play-Fingerprint
`6E:26:73:AB:76:E0:1F:36:C8:C0:EF:A2:2C:15:EC:18:95:13:2E:8E:F7:60:12:3F:86:91:40:CD:E1:DA:0C:09`
wurde am 16. Oktober 2026 aus dem Digital-Asset-Links-JSON der Play Console für
`de.akribos.app` übernommen. Er bezeichnet das App-Signaturzertifikat von Google Play;
das separate Upload-Zertifikat gehört nicht in die Domainzuordnung. Der bestehende
Fingerprint der direkt ausgelieferten APK bleibt zusätzlich gültig. Ein Store-Upload
allein belegt noch keine erfolgreiche Domainverifizierung auf einem installierten Gerät.

Für iOS ist das Entitlement `applinks:akribos.de` vorbereitet. Derzeit fehlt im App-Projekt
eine konfigurierte Apple-Entwicklerteam-ID. Vor einer iOS-Auslieferung sind die reale signierte
Application-ID (`<Application Identifier Prefix>.de.akribos.app`), ein passendes Provisioning-Profil
mit Associated Domains und eine redirectfrei ausgelieferte JSON-Datei
`/.well-known/apple-app-site-association` erforderlich. Es wird kein Platzhalter veröffentlicht.

Verträge: [Android-Domainzuordnung](https://developer.android.com/training/app-links/configure-assetlinks),
[Android-Verifizierung](https://developer.android.com/training/app-links/verify-android-applinks),
[Apple Associated Domains](https://developer.apple.com/documentation/xcode/supporting-associated-domains).

## Suche im sichtbaren Werk

Die App führt Text-, Strong-, Kommentar- und Parallelstellensuchen über
`GET /api/reader/search?resource=<id>&q=<Begriff>` aus. `resource` bezeichnet genau das
aktuell sichtbare Werk. Die allgemeine Web-Suchseite bleibt für die Webanwendung erhalten;
ihre Auswahl mehrerer gespeicherter Bibelspalten ist nicht der Suchumfang der App.

Lexika verwenden `GET /api/reader/lookup?resource=<lexiconId>&q=<Lemma|Umschrift|Strong>`.
Dieser lesende Reader-Endpunkt prüft die aktuelle Ressourcenfreigabe, antwortet ausschließlich
mit `{resourceId, query, entry}` (Eintrag oder `null`) und verwendet keinen Ersatztext.
Antworten sind `private, no-store`. Die Kontositzung gilt für private Freigaben; ein API-Key
ist weder nötig noch eine Ausnahme von der Rechteprüfung.

## Eingebetteter Originaleditor

`GET /app/editor/<Dokument-UUID>?instanceId=<UUID>&theme=dark&fontScale=115&eInk=1`
lädt dieselbe `DocumentEditor.svelte`-Komponente wie die Webanwendung, einschließlich ihrer
Markdown-Konverter, Tiptap-Erweiterungen, Eingaberegeln und seriellen Speicherwarteschlange.
Die normale HttpOnly-Kontositzung und die Eigentümerprüfung von `getDocument` gelten weiterhin;
App-Header und `instanceId` sind keine Berechtigung. Fehlende Sitzung liefert 401, ein fremdes
oder fehlendes Dokument 404 und eine fehlende/ungültige Instanz-UUID 400. Optionales `bible`
wählt nur eine aktuell zugängliche Bibel für Zitate. Darstellung: `theme=light|dark`, `fontScale`
70–200 in Fünferschritten, `eInk=1`; ungültige Werte erhalten sichere Standardwerte.

Die Antwort ist `private, no-store` und `noindex, nofollow`. Ihre CSP erlaubt Ressourcen und
Verbindungen nur vom eigenen Origin; externe Bilder, Frames und Objekte sind gesperrt. Die
Embedroute überspringt an drei globalen Stellen sämtliche Reader-/Browserarbeitsbereiche:
Server-Rootlayout, Client-Fetch-/Browser-Tab-Initialisierung und sichtbares Rootlayout. Auch
Link-Preloading ist im Embed deaktiviert. Es entstehen weder Browser-Tab-Schlüssel noch
Workspace-, Lesestellen- oder Darstellungs-Cookies durch den Editor. Normale Webrouten bleiben
unverändert. Native Umgebung und serverseitige Rechteprüfung müssen unabhängig bestehen.

Der native Host öffnet ausschließlich die exakte HTTPS-Embedadresse seines konfigurierten
Origins und synchronisiert nur die passende Kontositzung. Jede WebView erhält eine neue
zufällige `instanceId`; sie bleibt für diesen Ladeversuch unverändert. Der JavaScript-Kanal
heißt `AkribosEditor`. Die Seite sendet JSON mit `postMessage`; Befehle gehen als Objekt an
`window.akribosEditorBridge.receive(...)`. Es werden keine Skripte aus Nutzdaten ausgeführt.

Alle Nachrichten enthalten `{protocol:1, documentId, userId, instanceId}`. Stimmen diese vier
Werte nicht mit der geladenen Instanz überein, wird ein Befehl ohne Datenantwort verworfen.
Ein Befehl trägt außerdem `id` (nichtleere, höchstens 100 Zeichen lange Korrelationskennung)
und `method`. Antworten tragen `type:'response'`, dieselbe `id`/`method`, `ok` und bei Fehler
`error`. Reguläre Antworten sowie `ready`, `state` und `navigate` enthalten:

```json
{
	"snapshot": {
		"title": "Titel",
		"markdown": "Aktueller Text",
		"revision": 7,
		"status": "dirty",
		"canUndo": true,
		"canRedo": false
	},
	"savedSnapshot": { "title": "Titel", "markdown": "Bestätigter Text", "revision": 7 }
}
```

`status` ist `saved`, `dirty`, `saving`, `error` oder `conflict`. `savedSnapshot` bezeichnet
exakt den zuletzt bestätigten Speicherstand; während einer laufenden Anfrage kann `snapshot`
bereits neuere Eingaben enthalten. Der Host darf einen verschlüsselten lokalen Entwurf erst
entfernen, wenn sein aktueller Inhalt dem bestätigten Stand entspricht. Inhalte erscheinen
nicht in URLs, Telemetrie oder Debuglogs. Die Bridge serialisiert Befehle und sendet
Inhalts-/Speicheränderungen verzögert um etwa 200 ms, keine Cursorbewegungen. Ein expliziter
Snapshot oder Flush serialisiert zuvor synchron auch die allerletzte visuelle Änderung.

| Methode           | Parameter und Wirkung                                                                                                                                                                                                                                                       |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `snapshot`        | Liefert aktuellen und bestätigten Stand ohne Speichern.                                                                                                                                                                                                                     |
| `restore`         | Nur vor `initialize`: `snapshot:{title,markdown,revision}` setzt einen lokalen Entwurf mit seiner ursprünglichen Revision. Kein Autosave, keine automatische Revisionserhöhung. Grenzen: 200 Titelzeichen, 1 MiB UTF-8-Markdown, positive sichere Ganzzahlrevision.         |
| `initialize`      | Einmalig nach nativer Entwurfsentscheidung; `mode:'edit'                                                                                                                                                                                                                    | 'read'`(Standard`edit`). Erst jetzt wird Eingabe freigegeben.                                                     |
| `setMode`         | `mode:'edit'                                                                                                                                                                                                                                                                | 'read'`; verändert weder Text noch Historie und speichert nicht. Eine bestehende Mutationssperre bleibt bestehen. |
| `blur`            | Entfernt den Eingabefokus, ohne Modus oder Inhalt zu verändern.                                                                                                                                                                                                             |
| `flush`           | Wartet die bestehende Speicherwarteschlange ab. Erfolg erst, wenn der aktuellste Text bestätigt ist.                                                                                                                                                                        |
| `prepareMutation` | Sperrt Eingaben vor dem Flush. Erfolg reserviert die bestätigte Revision für eine anschließende native Metadaten-/Anlagenaktion; Fehler gibt diese Reservierung wieder frei.                                                                                                |
| `finishMutation`  | Nur bei Reservierung: `document:{title,bodyMarkdown,revision}` oder `revision` bestätigt das Ergebnis der normalen nativen Metadatenaktion, optional `mode`. Revision darf nicht rückwärts gehen. Beendet die Reservierung; unveränderter Text behält Historie und Auswahl. |
| `cancelMutation`  | Hebt eine bestehende Reservierung ohne Text-/Revisionsänderung auf. Nach `finishMutation` nicht erneut senden.                                                                                                                                                              |
| `pause`           | Sperrt Eingaben, beendet eine etwaige Reservierung, entfernt Fokus und stoppt ausstehende Autosave-Timer; kein Save. Erhält den aktuellen Entwurf.                                                                                                                          |
| `resume`          | Hebt die Pausensperre auf, ohne automatische Wiederholung eines fehlgeschlagenen Saves.                                                                                                                                                                                     |
| `undo`, `redo`    | Nur im initialisierten, ungesperrten Bearbeitungsmodus. Verfügbarkeit steht im Snapshot.                                                                                                                                                                                    |
| `insert`          | `kind`: `paragraph`, `heading-1`, `heading-2`, `heading-3`, `bullet-list`, `ordered-list`, `quote`, `code-block`, `divider`, `table`, `footnote`, `bible`. Verwendet vorhandene Webeditorbefehle an der Auswahl. `bible` öffnet die normale `/bibel `-Eingabe.              |

Der Host verwendet diese vollständigen Abläufe:

- Öffnen: `ready` abwarten → lokalen Entwurf prüfen → gegebenenfalls `restore` → `initialize`.
- Bereich verlassen: `prepareMutation` → bestätigten Stand lokal sichern → `pause`; bei Rückkehr
  `resume`. Nach einem Speicherfehler bleibt die Entscheidung beim Nutzer; „auf diesem Gerät
  behalten“ verwendet `snapshot` → verschlüsselt sichern → `pause`, ohne automatische Wiederholung.
- Lesen/Bearbeiten wechseln: `prepareMutation` → `setMode` → `cancelMutation`. Die Inhalts- und
  Titelmutationen bleiben im Lesemodus gesperrt, die Tiptap-Instanz und Undo-Historie bestehen weiter.
- Metadaten oder Anlagen ändern: `prepareMutation` → bestehende API-Aktion mit bestätigter Revision
  → `finishMutation`; bei fehlgeschlagener API-Aktion `cancelMutation`.

`navigate` enthält zusätzlich `path`. Dokument-/Bibel- und ausdrücklich geöffnete externe
Links werden erst nach erfolgreichem Flush an die native Navigationsprüfung weitergereicht;
kein normales Svelte-`goto` darf den eingebetteten Editor verlassen. Im Bearbeitungsmodus setzt
ein Tippen auf einen Link im Text weiterhin den Cursor; das ausdrückliche Öffnen erfolgt über
dessen Kontextmenü. Erlaubte Linktypen sind lokale Pfade sowie sichere HTTP(S)-/Mailadressen.

Bekannte Fehlercodes sind `invalidMode`, `invalidRestore`, `alreadyInitialized`, `locked`,
`saveFailed`, `notPrepared`, `invalidRevision`, `unknownMethod`, `unavailable`, `operationFailed`.
Unerwartete Fehler enthalten keine internen Exceptiontexte; wenn die Serialisierung selbst
fehlschlägt, kann die Fehlerantwort ohne Snapshot kommen. Nach Disposition der Instanz werden
keine weiteren Nachrichten gesendet. Fremde oder verspätete Instanznachrichten muss auch der
native Empfänger verwerfen. Die WebView-Lebensdauer, App-Hintergrundwechsel, verschlüsselte
Entwürfe und deren explizite Wiederherstellung bleiben Aufgaben des nativen Hosts.

## Offline-Pakete (Vorbereitung)

Die Servervorbereitung stellt noch keinen Offline-Reader bereit. Die App muss
vor einer Nutzung die lokale Speicherung, den Offline-Start und die Behandlung
von Konto- und Berechtigungswechseln gesondert implementieren und testen.

`GET /api/app/offline/resources` liefert `{version: 1, owner, resources}` mit den
aktuell für den Reader und ausdrücklich offline freigegebenen Bibeln,
Kommentaren und Parallelstellenwerken. `owner` ist die aktuelle Konto-ID der Session
oder `null` für Gäste. Lexika sind im Version-1-Paketprotokoll nicht verfügbar.
`GET /api/app/offline/resources/{id}` liefert `{version: 1, owner, resource,
chapters}`. Die Liste enthält Kapitel mit vorhandenen Werkinhalten, aufsteigend nach
Buch und Kapitel; fehlende Kapitel enthalten keinen Text. Ein enthaltenes Kapitel
hat dieselbe Struktur wie die lesende Reader-Kapitel-API; persönliche Markierungen,
Sammlungen und Dokumentanker sind darin leer. Das Paket
enthält eine konsistente Datenbankaufnahme der Metadaten und Inhalte; `updatedAt`
ist ein Metadatum der Ressource, kein Lizenzablaufdatum. Pakete sind auf 128 MiB
unverschlüsseltes UTF-8-JSON begrenzt und liefern bei Überschreitung 413. Vor dem
Laden schützt zusätzlich eine konservative Größenschätzung; sie kann Pakete nahe
der Grenze ebenfalls ablehnen. Fehlende Rechte liefern 404.
Paketabrufe sind pro IP auf 30 pro Minute begrenzt; bei 429 enthält `Retry-After`
die Wartezeit in Sekunden.

Beide Endpunkte verlangen den App-Protokollheader, prüfen Session und aktuellen
Reader-Grant sowie `offline_enabled` serverseitig und antworten `private, no-store`.
Eine erfolgreiche Offline-Lizenz ersetzt keinen Reader-Grant. Die App muss Ursprung,
Konto und Werk bei jedem lokalen Zugriff trennen; ein Antwort-`owner`, der nicht zum
aktuellen Konto passt, darf nicht übernommen werden. Beim nächsten Kontakt muss sie
entzogene oder geänderte Berechtigungen berücksichtigen. Ein auf einem getrennten
Gerät bereits gespeichertes Paket kann der Server nicht sofort widerrufen: Der Entzug
wird erst bei erneutem Kontakt erkennbar. Für Rechteinhaber, die etwas anderes
verlangen, muss die Offline-Freigabe ausgeschaltet bleiben. Diese Schnittstelle
legt keine allgemeine Lizenzdauer fest.

Beide Paketendpunkte liefern bei Erfolg `x-akribos-package-bytes` mit der
exakten UTF-8-Länge des unkomprimierten JSON-Bodys. Der Header bleibt auch
bei HTTP-Kompression als Bezugsgröße für bereits entpackte Bytes gültig.
Kataloge und Fehlerantworten enthalten ihn nicht.

## Offline-Lexika (Version 2, getrennt)

`GET /api/app/offline/v2/lexicons` liefert `{version: 2, owner, resources}` für aktuell lesbare, ausdrücklich offline freigegebene Lexika. `GET /api/app/offline/v2/lexicons/{id}` liefert `{version: 2, owner, resource, entries}`. Jeder Artikel enthält `strong`, `language`, `lemma`, `transliteration`, `pronunciation`, `definitionHtml`, `derivationHtml`, `kjvDefinitionHtml`, `germanTranslation` und `seeAlso`. Die Einträge sind nach Strong-ID sortiert. `owner` ist die aktuelle Konto-ID oder `null` für Gäste.

Diese eigenen Endpunkte sind opt-in und verändern die Version-1-Antworten nicht. Sie prüfen denselben App-Header, aktuellen Reader-Grant und die explizite Offline-Freigabe; Antworten sind `private, no-store`. Das Paket ist auf 32 MiB begrenzt; Rechteentzug ergibt 404, zu große Pakete 413. Paketabrufe teilen das Limit von 30 pro IP und Minute mit Version 1; bei 429 nennt `Retry-After` die Wartezeit. Die Prüfung von Konto, Ursprung und Widerruf sowie die verschlüsselte Speicherung bleiben Aufgabe der App. Eine offlinefähige Suche, Wortverknüpfung oder Statistik wird damit nicht zugesagt.

## Neuigkeiten

Seit App 1.0.1 enthält jede native Anfrage für Bootstrap, Seiten und Aktionen
`x-akribos-installed-version` mit der installierten Version im Format `X.Y.Z`, ohne Buildnummer.
`x-akribos-app: 1` und der Antwortheader `x-akribos-app-version: 1` bezeichnen weiterhin
die Protokollversion. Die Versionsangabe dient nur der Darstellung und gewährt keine Rechte.

Der Server vergleicht die drei Zahlen pro Anfrage. Bei installierter 1.0.1 erscheint etwa
`v1.0.1`, während `v1.0.2` erst nach einem Update sichtbar wird. Fehlt die Version oder ist
sie ungültig, sehen native Clients App-Hinweise bis 0.9.0, der ersten Version mit Neuigkeiten.
Für App-Releases ohne auswertbaren Tag bleibt die Anzeige auf das Web beschränkt.
Der Filter gilt auch für den roten Punkt, die Seitenzahl, Direktlinks und die Aktion `read`.
Die App zeigt nur passende App-Releases und redaktionelle Hinweise. Web-Releases sind
auch bei fehlender Versionsangabe ausgeschlossen. Der Browser behält die gesamte Historie.

Bootstrap und Layout liefern `unreadNews` mit `id` und `title` des neuesten sichtbaren Beitrags,
solange das Konto ihn noch nicht bestätigt hat. Sonst ist `unreadNews` gleich `null`.
Nur der erste Beitrag auf Seite 1 kann `read: false` haben. Alle älteren Beiträge liefern
`read: true`, auch ohne eigene Lesebestätigung. Der Lesestatus sichtbarer Beiträge gilt geräteübergreifend. Der Navigationseintrag `news` steht angemeldeten Konten zur Verfügung.
Die App-Seite `/news` liefert `entries` in absteigender Veröffentlichungsreihenfolge
(`id`, `title`, `body` als Text, `publishedAt` als ISO-Zeit, `read`, `releaseRepo`, `releaseTag`), `newsletterSubscribed`
sowie `pageNumber` und `pageCount`. `?page=N` öffnet eine Seite mit bis zu 20 Beiträgen,
`?entry=UUID` die Archivseite für den angegebenen Beitrag. Die Aktion `read` bestätigt genau
die übermittelte `id`. Erscheint inzwischen ein neuerer Beitrag, bleibt dieser ungelesen.
`subscription` erwartet `subscribed` mit dem String `true` oder `false`.
Beide bestätigen Erfolg mit `{ ok: true }`. Web und App teilen den Lesestatus und das
Abonnement des Kontos. Den öffentlichen Abmeldelink `/newsletter/unsubscribe?token=…`
öffnet der Browser. Die Administration ist ausschließlich im Web verfügbar.
GitHub-Einträge enthalten den Quelltext der Release-Notes und die Quelle `web` oder `app`.
Für redaktionelle Hinweise sind beide Release-Felder `null`. Der öffentliche Lesezugriff
auf Release-Notes gilt nur für den Browser.

## Lesepläne und Lesefortschritt

`POST /api/reading-plans` verwendet dieselbe Sitzung in Web und App, auch im lokalen Reader-Modus.
JSON mit passendem Origin und maximal 256 KiB. Der Server prüft `owner` gegen die Sitzungskennung
des Kontos. Gastpläne bleiben bis zur ausdrücklichen Übernahme lokal. Die Antwort ist privat und
wird nicht zwischengespeichert.

- `client` ist eine zufällige 32-stellige Hex-Kennung des lokalen Kontospeichers, `after` der
  letzte bestätigte Zähler ab 0, `revision` die letzte bekannte Kontoversion oder `null`.
- `changes` enthält bis zu 64 aufeinanderfolgende Aktionen. Ein leeres Array fragt Änderungen ab.
  `add` enthält einen Plan mit stabiler ID, Angabe von Startdatum ohne Zeitzone, ISO-Wochentagen,
  Abschnittsindizes in `done` und optionalen UTC-Zeiten in `completedAt`. Bei der Übernahme bisheriger
  Daten bewahrt `imported` die bestehende Auswahl. Pläne mit gleichem Namen dürfen parallel laufen.
- `mark` setzt für `id` und `index` einen UTC-Zeitpunkt in `at` oder entfernt ihn mit `null`.
  Die erste Bestätigung bleibt beim erneuten Abhaken erhalten. `pause` setzt `paused`, `select`
  wählt einen Plan und optional einen Abschnitt, `remove` löscht den Plan. Aktionen zu inzwischen
  gelöschten Plänen können sie nicht wiederherstellen.
- Unter Kontosperre werden nur neue Aktionen verarbeitet. Für dasselbe Feld zählt die letzte
  neue Aktion. Die Antwort enthält `owner`, `through`, `revision` und bei Änderungen oder Erstanfrage
  `library` mit `plans` und `active`. Erst nach Bestätigung wird die lokale Warteschlange gekürzt.
  Der Server begrenzt auf 128 Pläne und 1024 schreibende Installationen pro Konto.
