# Akribos – Arbeitsnotizen für Agents

Diese Datei ist die dauerhafte Orientierung für Änderungen in diesem Repository. Sie muss bei jeder
Architekturänderung und bei neuen, nicht offensichtlichen Invarianten im selben Change aktualisiert
werden. Ausführlichere Hintergrundtexte liegen in `docs/architecture.md`, `docs/importing.md`,
`docs/operations.md` und `docs/unified-notes.md`.

## Deployments und Wartungsseite

Die Produktion besteht aus dem einzelnen Webdienst in `compose.yaml` (2 CPUs, 2 GiB RAM,
2560 MiB inklusive Swap) und einer eigenständigen PostgreSQL-17-Ressource. `AKRIBOS_DB_HOST`
muss über das private Coolify-Netz erreichbar sein. Port 5432 bleibt intern. Bei der Trennung
Passwort, Session- und Backup-Schlüssel sowie die tatsächlichen Volumes `uploads` und `backups`
erhalten. Ein Web-Deploy darf PostgreSQL weder neu starten noch dessen Datenvolume verwalten.
Compose bietet keine Rolling Updates. Pro Datenbank darf nur eine App laufen. Ablauf, Prüfungen,
Wartungsseite und Rückfall stehen in `docs/operations.md` unter Deploying.

Coolifys Auto-Deploy bei Push bleibt deaktiviert. Erst ein veröffentlichtes GitHub-Pre-Release
(`published`) aktualisiert `dev` und ruft den Dev-Webhook auf. Ein stabiles Release (`released`,
auch bei Hochstufung) erfordert einen Commit auf `main` und aktualisiert `latest`. Die
Actions-Repositoryvariable `AKRIBOS_LIVE_DEPLOY_HOLD=1` unterdrückt nur den Live-Webhook.
Bei einer Migration vor Veröffentlichung setzen, geprüftes Image manuell umschalten und die
Variable nach erfolgreicher Kontrolle wieder entfernen. Der manuelle CI-Lauf auf
`codex/dev-release` veröffentlicht nur `dev-<Commit-SHA>` ohne Deployment.

Beide veröffentlichten Web-Images prüft Grype auf einem GitHub-Runner anhand des Build-Digests.
`image-scan.yml` meldet Befunde an GitHub Code Scanning. Scan- oder Uploadfehler verhindern den
Webhook. Die lokalen Coolify-Scans beider Webdienste bleiben aus, weil der Image-Export und die
Analyse auf dem geteilten Host zu hoher Speicher- und Datenträgerlast führten. Der manuelle
Digest-Scan ändert weder Tags noch laufende Container.

Vor jedem konfigurierten Webhook müssen drei Anfragen an `/healthz/deploy` im Abstand von
zehn Sekunden HTTP 204 liefern. Bei Speicherdruck, I/O-Stau, fehlenden Messwerten, Import- oder
Backup-Aufträgen bleibt der Dienst in Betrieb und der Deploy schlägt vor dem POST fehl.
Der gesonderte Healthcheck `/healthz` bleibt davon unabhängig. Die Images prüfen ihn mit
`node scripts/healthcheck.mjs` ohne curl. Stabile Releases und Pushes auf `main` dürfen Tests
nur bei exakt gleichem Git-Baum und erfolgreicher CI des zugehörigen gemergten PR übernehmen.

Die Testdatenbank `akribos_dev` ist getrennt von Live.
Das Dev-Image prüft vor der Migration den Datenbanknamen und `ORIGIN=https://dev.akribos.de`.
Nur die Testinstanz darf beim ersten Start die mitgelieferten Testwerke einspielen. Sie verwendet
eigene Secrets und Volumes, keine Produktionsdaten, keinen externen Mailversand und keine
geplanten Sicherungen. Bei dieser Dev-Origin startet der Backup-Scheduler auch bei aktivem
Zeitplan in der Datenbank nicht. Auf Dev deaktivieren wir die Suchmaschinenindexierung. Auch veröffentlichte
GitHub-Vorabversionen sind hier sichtbar. Maßgeblich ist die feste Server-Konfiguration, nie ein Request-Header.
Keine parallelen Versionswechsel mit aktiven Importen, Sicherungen oder Migrationen.
Live und Dev stoppen nach dem HTTP-Shutdown die Timer und warten auf registrierte Hintergrundarbeit,
bevor der Datenbankpool schließt. Vom Request losgelöste Jobs mit Datenbankzugriff müssen mit
`trackBackground` erfasst werden. Das gilt auch für Arbeit, die ein laufender Timer noch startet.

## Projekt und Befehle

Akribos ist eine SvelteKit-5-Anwendung (Runes) mit TypeScript, PostgreSQL/Drizzle und einem Node-Adapter.
Paketmanager ist `pnpm` (Node >= 24).

Bei einem stabilen Release veröffentlicht GitHub Actions das geprüfte Produktionsimage unter
`ghcr.io/akribos-biblestudy/akribos`. Ein Push auf `main` überspringt die Tests nur,
wenn ein erfolgreicher PR-Lauf denselben Git-Baum geprüft und dokumentiert hat. Fehlt der Nachweis,
prüft der Push-Lauf den Stand selbst. `compose.yaml` darf für den App-Service kein
`build:` enthalten: Coolify zieht ausschließlich das vorgebaute Image und löst den Deploy erst über
den nachgelagerten Actions-Webhook aus. Dieser ruft den Coolify-Deploy-Endpunkt mit `POST` auf;
ein `GET` wird von der Produktionsinstanz mit HTTP 405 abgewiesen.

- `pnpm check`: Svelte- und TypeScript-Prüfung
- `pnpm lint`: Prettier-Check und ESLint
- `pnpm test:unit --run`: Unit-Tests
- `pnpm test:e2e`: eigene Testdatenbank vorbereiten, Produktions-Build starten, Playwright ausführen
- Einen Reader-Test gezielt ausführen: `pnpm test:e2e:only e2e/reader.e2e.ts -g "Testname"`

Vor dem Abschluss `pnpm check` und gezielte, für den Change relevante Tests ausführen. Der Release-Ablauf
vermeidet vollständige lokale Unit- und E2E-Testläufe; die umfassende Prüfung übernimmt die bestehende CI.
Vor Push/PR die geänderten Dateien gezielt linten und relevante Regressionen prüfen. Erst nach grüner CI
mergen und nach einem Release das Deployment mit Healthcheck sowie einer konkreten Funktionsprüfung
auf der jeweiligen Instanz bestätigen. Keine Migration manuell erfinden, wenn eine Schemaänderung mit Drizzle generiert werden kann.
Bestehende, fremde Änderungen im Worktree nicht überschreiben.

## Verzeichnis- und Schichtenmodell

- `src/lib/bible/`: reine Domänenlogik (Bücher, Referenzen, Segmentmodell, Parser), ohne Server-I/O
- `src/lib/server/`: Datenbank, Repositories, Auth, Mail, Import und serverseitige Einstellungen
- `src/lib/components/`: wiederverwendbare Svelte-Komponenten
- `src/routes/`: SvelteKit-Seiten, Form Actions und API-Endpunkte
- `drizzle/`: Migrationen und Snapshots
- `scripts/`: Migration, Import, Seed und E2E-Datenbank
- `data/`: gebündelte Bibel-, Wörterbuch- und Importquelldaten
- `e2e/`: Playwright-Tests gegen den Seed aus `scripts/seed.ts`

Die Abhängigkeitsrichtung ist wichtig: `src/lib/bible` importiert niemals aus `src/lib/server`. Bibeltext
wird als sichere strukturierte Segmente plus flacher Suchtext gespeichert. Die UI rendert Segmente mit
`VerseText.svelte`; importiertes HTML darf nicht ungeprüft in den Bibeltext gelangen.

`VerseText` blendet im Lesetext die von Akribos-Bible erzeugte Fußnote „Automatische Wortzuordnung;
fachlich noch nicht bestätigt.“ aus. Bestehende Importe enthalten deren XML-Typ nicht mehr; erkannt
wird deshalb ausschließlich dieser whitespace-normalisierte Text mit leerem Marker. Normale Fußnoten
bleiben sichtbar. Die Fundstellen im Lexikon-Tab und auf den Strong-Seiten aktivieren ausdrücklich
`showStrongAssignmentNotes`; dort benennt der Hinweis das unmittelbar vorhergehende Wort und die
studierte Strong-Nummer. Nur reine Leerzeichen dürfen Wort und Hinweis trennen. Hinweise zu anderen
Strong-Nummern im selben Vers werden in dieser Wortstudie nicht gezeigt. Gespeicherte Segmente,
Strong-Zuordnungen und Wortindizes werden dabei nicht verändert. Die Zuordnungsunsicherheit gilt nach
demselben Quellsignal im Alten und Neuen Testament; sie ist unabhängig von der Übersetzung eines
Lexikonartikels. Ein fehlender Hinweis belegt keine abgeschlossene fachliche Prüfung.

Vershinweise vor dem ersten Textwort erscheinen am Versende. `placeVerseNotes` bereitet ausschließlich
die Anzeige vor und fasst sie mit vorhandenen Hinweisen am letzten Wort/Versende zu einem Marker und
Popup zusammen; Quellmarker und sämtliche Inhalte bleiben erhalten. Wortgebundene Hinweise innerhalb
des Verses und automatische Strong-Zuordnungswarnungen behalten ihre Position. Gespeicherte Segmente,
Suchtext und Wortpositionen ändern sich nicht. Der Reader normalisiert den vollständigen Vers vor
`splitVerseLead`; die beiden `VerseText`-Teilaufrufe setzen `completeVerse={false}`, damit ein Hinweis
zum ersten Wort nicht irrtümlich als neuer Vershinweis ans Ende wandert.

USX-/USFX-Importe übernehmen `x-akribos-status="unreviewed"` an Strong-Wörtern in
dasselbe Notizsegment. Ein bereits unmittelbar wortgebundener Hinweis wird nicht doppelt erzeugt;
Originalnotizen bleiben erhalten. `confirmed`, fehlende und unbekannte Statuswerte erzeugen keinen
neuen Hinweis und werden nicht als positive Prüfbestätigung gespeichert. Die Zuordnung bleibt an
der konkreten getaggten Wortposition; Text, Suchtext und Wortindex ändern sich dadurch nicht.
Frühere USX-Importe benötigen einen Reimport, da der verworfene Quellstatus nicht aus den gespeicherten
Segmenten rekonstruiert werden kann. Es gibt keinen automatischen Backfill oder schreibenden GET.

Der Gottesname (`nd` in USX/USFX/USFM) ist wie `wj` ein Containersegment (`isContainerSegment()`):
Wörter darin bleiben Strong-Wörter mit unveränderten Positionen, Suchtext und Wortzählung. `VerseText`
setzt ihn in Kapitälchen („HERR“). Überschriften und Fußnoten bleiben reiner Text ohne Kapitälchen.
Bestehende Importe erhalten die Kennzeichnung nur durch Reimport, nicht per Backfill.

## Feedback, Strong-Prüfung und Bibelexport

Feedback wird über `/feedback` nur von angemeldeten Konten angenommen. Werk und Stelle sind bei
inhaltlichen Fehlern erforderlich; Meldungen und Anhänge sind nur für Administratoren zugänglich.
Kontolöschung entfernt die Kontozuordnung, nicht die Meldung. Der Excel-Export enthält keine
Kontofelder oder internen Notizen und schreibt Nutzereingaben als Text statt als Formeln.
Beim Einstieg über „Feedback geben“ wird die vollständige aktuelle Seitenadresse einschließlich
Query und Fragment tablokal an das Formular übergeben und nur in den Admin-Details angezeigt.
Die sortierbaren Tabellenfilter gelten auch für den Excel-Export. Erkannte Bibelstellen und
Strong-Nummern öffnen das zugehörige Werk über die regulären Reader-Zugriffsprüfungen.

Die Strong-Prüfberechtigung ist eine zusätzliche Einzelberechtigung und gewährt weder Administration
noch Zugang zu privaten Werken. Prüfungen gelten für ein konkretes Wortvorkommen. Im Lexikon-Tab
verschwindet die Warnung bei einer freigegebenen Bestätigung. Freigegebene Fehler bleiben als
Warnung sichtbar. Ein Fingerabdruck des Verses bindet Entscheidungen an die geprüfte Versfassung.
Fehlende Warnungen sind keine Bestätigung.
Die Prüfungs- und Freigabeansicht markieren das konkrete getaggte Wort im vollständigen Vers und
laden ein lesbares Lexikon erst nach Auswahl. Die Prüfungsübersicht paginiert offene Wortzuordnungen
nach Fingerprint-Abgleich, nicht Rohverse; ausstehende Entscheidungen anderer bleiben anonym. Auch
Administratoren benötigen die Leserfreigabe, bevor private Bibeltexte angezeigt oder geprüft werden.

Öffentliche Bibeldownloads benötigen eine ausdrückliche separate Freigabe für ein öffentliches,
fertiges Werk. Beim erneuten Import oder beim Wechsel auf privat entfällt die Downloadfreigabe.
Die Freigabe sperrt die Ressourcenzeile und prüft deren Formularversion, damit eine veraltete
Bestätigung nicht nach einem Reimport oder einer Sichtbarkeitsänderung eine andere Ausgabe freigibt.
Öffentliche Exporte begrenzen die Anzahl gleichzeitiger Downloads und die Abrufe pro IP.
Die Akribos-Bibelsicherung enthält gespeicherte Inhalte und Prüfungen; beim ursprünglichen Import
verworfene Quellbestandteile können aus ihr nicht rekonstruiert werden. Öffentliche Downloads dürfen
keine personenbezogenen Prüfungsdaten oder unveröffentlichte Entscheidungen enthalten.
Das versionierte Akribos-JSON ist das vollständige Wiederherstellungsformat; ein USX-3-ZIP dient
dem Datenaustausch und kann bestimmte Akribos-Daten nicht vollständig abbilden. Die Wiederherstellung
ersetzt den Bibelbestand atomar, setzt die Sichtbarkeit auf privat und hebt die Downloadfreigabe auf;
ein zuvor archiviertes Quellformat bleibt als Datei bestehen, aber nicht als aktueller Import verknüpft.
USX exportiert aktuelle freigegebene Strong-Entscheidungen als Fußnoten und in einem an die
USX-Dateien gebundenen Manifest. Beim Import werden Zuordnungen an Wortposition und Strong-Nummer
geprüft; bestehende aktuelle Entscheidungen bleiben erhalten und Konflikte werden gemeldet.
Prüfsummen sichern die Übereinstimmung der Dateien, belegen aber nicht deren Herkunft.

## Bibelverse kopieren

Das Kopieren einer Textauswahl innerhalb einer Bibelspalte übernimmt die vollständigen betroffenen
Verse aus den Segmentdaten. Aufeinanderfolgende Verszeilen desselben Werks erhalten eine gemeinsame
Bereichsangabe. Ein kapitelübergreifender Bereich verbindet die letzte Verszeile eines Kapitels
mit Vers 1 des nächsten Kapitels. Auswahl über mehrere Spalten oder außerhalb von Bibelversen
sowie Eingabefelder und Editoren behalten das native Kopierverhalten.
Versmenü, Kontextmenü für Bibelstellen und Auswahl nutzen dieselbe Formatierung: Die persönliche
Einstellung bestimmt, ob die Stellenangabe vor oder nach dem Text steht und ob das Werkkürzel
ergänzt wird. Gäste verwenden Stellenangabe vor dem Text ohne Kürzel.

## Nutzerhilfe, Administrationshilfe und Produktbilder

`/help` bietet Themenübersicht und eine serverseitige GET-Suche über `q`. Der typisierte Katalog
unter `src/lib/help/` liefert Themen, vollständige Anleitungen und die Ziele für Suche und
Sitemap. Themen rendern ihre Schritte direkt unter `/help/[topic]`. Anker verlinken auf Aufgaben
und Abschnitte derselben Seite. Die bisherigen 13 `/help#…`-Anker bleiben auf den Themenkarten
erhalten. Bekannte alte Artikelpfade leiten auf die Themenseite weiter. Dabei erhält der Browser
das ursprüngliche Fragment, während der Übergangsparameter den alten Artikel identifiziert.
Unbekannte oder nicht lesbare Artikel liefern 404.

`TutorialVideo.svelte` lädt die MP4-Datei erst bei Benutzung und bietet deutsche Untertitel an.
Docker und die Browser-Tests installieren dieselben Webdateien aus einem versionierten,
prüfsummengeprüften Archiv. Für [Videoaufbereitung und Medienaktualisierungen](docs/operations.md#container-registry-and-automatic-deployment)
gilt der dort dokumentierte Ablauf. Der Katalog in `src/lib/tutorial-videos.ts` und die
Folgenzuordnungen der öffentlichen Hilfe müssen dieselben Folgen abdecken. Die native Hilfe
öffnet einzelne Videoabschnitte über `/help/mobil#app--lesen`, `/help/mobil#app--e-ink`
sowie `/help/leseplaene` mit `#erstellen`, `#weiterlesen`, `#nachholen` oder `#teilen`.
Diese Anker beim Überarbeiten der Texte für bereits installierte Apps erhalten.

Bedienfragen und Stichwörter verwenden dasselbe GET-Formular unter `/help?q=…`. Die Suche
verknüpft die redaktionellen Aufgaben mit dem zugänglichen Hilfekatalog. Pro Artikel erscheint
höchstens ein Treffer im normalen Listenformat. Web und App verwenden ihre jeweiligen Abschnittslinks.
Die Suche läuft lokal, auch bei konfiguriertem KI-Anbieter. Eingaben stehen wie bisher in der
Such-URL. Die Anwendung speichert keinen Frageverlauf und protokolliert nur den Anfragepfad.

Die bisherige POST-Aktion `?/ask` bleibt für bereits geöffnete Formulare kompatibel.
Nur dort werden Sitzung und Rolle vor der Auswahl und unmittelbar vor der Rückgabe erneut geprüft.
Die optionale externe Auswahl setzt ein abgenommenes, exakt passendes Raw-Modellprofil, ein
bestätigtes kostenloses Cloudflare-Konto und die ausdrückliche Auswahl im alten Formular voraus.
Sie erhält nur öffentliche Karten und eine uneindeutige Frage. Adminfragen bleiben lokal.
Vor dem einzigen Aufruf
reserviert eine PostgreSQL-Transaktion alle Kontingente gemeinsam in `settings.help-ai-budget-v1`
(Schlüssel der vorhandenen Tabelle). Timeout und Fehler verbrauchen die Reservierung. Änderungen an
Modell, Format, Karten oder Kostenannahmen erfordern eine neue Abnahme. Der Offline-Vergleich unter
`scripts/help/` verwendet ausschließlich feste synthetische Fälle. Das Betriebsverfahren,
Tokenobergrenzen und die Referenzmessung stehen in `docs/help-questions.md`.

Administrationshilfe (`audience: admin`, `/help/administration` einschließlich aller Unterseiten)
ist ausschließlich für angemeldete Administratoren zugänglich. Direkte Aufrufe müssen die Rolle
serverseitig prüfen. Themenübersicht, Suche, Navigation, verwandte Artikel und serialisierte
Hilfedaten dürfen Gästen und normalen Konten keine Adminartikel anbieten; bloßes Ausblenden in der
Oberfläche genügt nicht. Die öffentliche Sitemap und Landingpage enthalten keine Adminhilfelinks.
Die API-Hilfe bleibt ein eigener, öffentlich erreichbarer Fachbereich. Rollenabhängige Hilfeantworten
dürfen nicht öffentlich gecacht werden. Bei neuen Artikeln und Querverweisen ist diese Zugriffsgrenze
mitzupflegen und mit Gast-, Nutzer- und Adminzugriff zu prüfen.

Die interaktive API-Referenz unter `/api/docs` bindet Scalars CSS nur während ihrer eigenen
Mount-Laufzeit im Dokument ein, damit auch ausgelagerte Dialoge gestaltet bleiben. Kein globaler
Scalar-CSS-Import: Beim Verlassen zuerst die Instanz zerstören, dann ihr Stylesheet entfernen und
die vorherigen `light-mode`-/`dark-mode`-Klassen am Body wiederherstellen, damit SPA-Navigation
das Design der übrigen Anwendung nicht verändert.

Artikel-HTML ist ausschließlich versionierter redaktioneller Inhalt, niemals ungeprüfte Eingabe
oder importiertes HTML. `HelpScreenshot.svelte` dient Hilfe und Landingpage gemeinsam: ein normaler
Bildlink bleibt ohne JavaScript bedienbar; der Dialog bietet Vergrößerung auf Originalgröße,
Escape und Fokusrückgabe. Öffentliche Live-Aufnahmen liegen unter `static/help/live/`. Adminbilder
liegen ausschließlich unter `src/lib/server/help/images/` und werden über `/help/media/[image]`
ausgeliefert. Dieser Endpunkt prüft die Administratorrolle, antwortet sonst mit 404 und setzt
`private, no-store`, `Vary: Cookie` sowie `noindex, nofollow`. Die `?inline`-Imports in
`src/lib/server/help/admin-images.ts` halten die Bilddaten im Serverbuild; Adminbilder dürfen keine
öffentliche Assetkopie erhalten. Herkunft und Aufnahmezustände sind in `docs/help-screenshots.md`
dokumentiert. Zugangsdaten und Sessiondateien
gehören nicht ins Repository. Die Produktbilder dürfen keine Zugangscodes oder echten Kontaktdaten
zeigen; Beispielinhalte werden im dafür vorgesehenen Demokonto angelegt, nicht ins Bild montiert.

## Leseschrift und Schriftgrößen

„Akribos Text“ 2.000 kombiniert Source Serif 4.005 für lateinische Schrift mit Gentium Book 7.000
für das gesamte polytonische Griechisch. Pro Gewicht und Neigung gehören beide Zeichensätze
in dieselbe Fontdatei. Die Höhen von o und ο werden samt Metriken und Akzentankern angeglichen.
Die sechs statischen Schnitte (400/600/700, aufrecht und kursiv) werden lokal als WOFF2 geladen.
Hebräisch bleibt separat in Noto Sans Hebrew. Kein externer Schriftendienst.
Quellen, Prüfsummen und beide Urhebervermerke stehen unter `data/fonts/akribos-text/`,
der reproduzierbare Build unter `scripts/fonts/` und in `docs/typography.md`.
Die verlustfrei entpackten TTF-Dateien in `data/fonts/pdf/` sind auch die Quelle für die native
App. Das Impressum bindet die mitgelieferten OFL-Texte aus diesem Verzeichnis ein. Nach
Schriftänderungen auch die App-Kopien und die PDF-Beispiele für die Kontoeinstellungen erneuern.
Die Typst-Textkante erhält die bisherigen Grundlinienabstände aller drei Vorlagen unabhängig
von der geänderten Versalhöhe.

`src/lib/typography/fonts.css` definiert die Dateien; `layout.css` ist die gemeinsame Größenskala:
Bibel-, Kommentar-, Lexikon- und Dokumenttext einheitlich 1,125 rem, Zeilenhöhe 1,7. Berechnete Größen
werden an `.reading-preferences` mit dem Geräteskalierungswert erneut aufgelöst, damit vererbte
CSS-Variablen die persönliche Vergrößerung nicht verlieren. Bedienelemente und Lexikonlabels bleiben
in festen rem-Größen. Auch die Kontovorschau liest den gerätelokalen Schriftgrößenwert.
Abschnittsüberschriften im Bibeltext verwenden das 1,2-Fache der aktuellen Leseschriftgröße,
einschließlich persönlicher Skalierung; feste kleine UI-Schriftgrößen gehören hier nicht hin.
Der fortlaufende Bibeltext im Web verwendet Blocksatz; Abschnitts- und Buchüberschriften
bleiben am Zeilenanfang ausgerichtet. Die letzte Absatzzeile wird nicht gestreckt.
Verse mit expliziten Zeilenumbrüchen aus der Quelle stehen im Reader jeweils in einem eigenen,
linksbündigen Block; Verse ohne solche Umbrüche bleiben im fortlaufenden Text. Das gilt unabhängig
von Buch und Übersetzung und verändert weder gespeicherte Segmente noch Kopiertext oder Wortindizes.
Die persönliche Skalierung reicht von 70 bis 200 % in 5-%-Schritten; `src/lib/reader/font-scale.ts`
ist die gemeinsame Quelle für Server, Bedienelemente und Hilfetext, der DB-Check in `users` muss
übereinstimmen. Unterhalb von `sm` sind A−/A+ im Reader-Header ausgeblendet und stehen stattdessen als
eigene Zeile im Konto-Menü; deren Sichtbarkeit hängt ausschließlich an Utility-Klassen, weil
komponenteneigenes `display` Tailwinds `sm:hidden` überschreiben würde.

Nach einem verspäteten Schrift-Download richtet der Reader die aktuell sichtbaren Tab-Referenzen
programmatisch erneut aus; er schreibt dabei weder eine neue URL noch einen neuen Workspace.
Inaktive Textstreams bleiben erhalten, ihre bisherigen Pixelpositionen werden ungültig. Beim späteren
Öffnen wird stattdessen ihre gespeicherte Stelle ausgerichtet. Kapitelreferenzen erhalten dadurch
keinen zusätzlichen Vers 1.

Die zugängliche Datentabelle von `GlossChart` liegt in einem visuell verborgenen Blockcontainer.
Der 1-Pixel-Clip darf nicht direkt an der Tabelle liegen: Ihre intrinsische Mindestbreite würde
bei langen Übersetzungsformen trotzdem einen horizontalen Seitenüberlauf verursachen.

## Private Ressourcenfreigaben

`resource_user_grants` erteilt einzelnen Konten Zugriff auf nicht öffentliche Werke. Nur fertige
Ressourcen (`status = ready`) sind lesbar; ein Grant veröffentlicht kein Werk und umgeht keine
Importsperre. Administration und Ressourcenlöschung erhalten keine implizite Reader-Freigabe.
Die Admin-Seite speichert Freigaben separat von Metadaten und serialisiert Änderungen je Ressource;
gesperrte oder unbekannte Konten werden abgewiesen. Konto- und Ressourcenlöschung entfernen ihre Grants.

`readableResourceCondition(userId)` prüft öffentliche Sichtbarkeit oder einen expliziten Grant eines
aktiven Kontos. Kontenabfragen werden nicht im globalen Ressourcencache gespeichert: Widerruf wirkt bei
der nächsten Serveranfrage, auch für Kapitel, Suche, Lexikon, Strong-Statistik und gespeicherte
Arbeitsbereiche. Standardbibel und private Dokumentanker dürfen ebenfalls freigegebene Bibeln verwenden.
Öffentliche Notiz-/Sammlungsseiten und Sitemap wählen weiter nur öffentliche Bibeln. Ein geteilter
Reader-Link erteilt keine Rechte; nicht verfügbare Tabs werden beim Öffnen herausgefiltert.

Die Ressourcen-/Kapitel-/Such-API berücksichtigt nur die Session oder einen Schlüssel mit `personal`-
Scope. Ein `public`-Schlüssel übernimmt nie die Grants seines Besitzers; Origin-Header allein sind keine
Berechtigung. Personalisierte Antworten einschließlich aller Antworten auf persönliche API-Schlüssel
sind `private, no-store`. Bereits vom Berechtigten geladener Text lässt sich durch Widerruf nicht aus
seinem Browser zurückholen; weitere Serverabfragen prüfen die Freigabe erneut.

Auch Markierungsübersichten prüfen die aktuelle Ressourcenfreigabe beim Text-Join. Alte Markierungen
bleiben bei Widerruf erhalten, liefern aber keinen gesperrten Text. Teilmarkierungen validieren ihre
Wortgrenzen ausschließlich anhand einer aktuell verfügbaren, fertigen Bibel. API-Schlüssel beider
Scopes sind bei gesperrtem Konto ungültig; nach Entsperren gelten nicht widerrufene Schlüssel wieder.

## Ressourcenfreigabe für die öffentliche API

Die vorbereitete Offline-Lizenz `resources.offline_enabled` ist standardmäßig ausgeschaltet und
unabhängig von API-Freigabe und Reader-Zugriff. `readableResourceCondition(userId, 'offline')`
verlangt zusätzlich einen fertigen und für das aktuelle Konto lesbaren Inhalt; nie einen alten
Ressourcencache für die Prüfung verwenden. Die Paket-API und ihre Grenzen sind in
`docs/native-app-api.md` dokumentiert; sie implementiert noch keinen Offline-Reader.
Offline-Pakete der Version 1 für Bibeln, Kommentare und Parallelstellen sind auf 128 MiB
UTF-8-JSON begrenzt; eine konservative Datenbankschätzung kann bereits vorher ablehnen.
Das separate Lexikonpaket der Version 2 bleibt auf 32 MiB begrenzt. Die App muss die
Version-1-Grenze ebenfalls unterstützen.
Reimporte müssen die administrative Entscheidung erhalten.

`resources.api_enabled` ist die vom Administrator gesetzte Lizenzfreigabe für `/api/v1`; neue und
bestehende Ressourcen starten kompatibel mit `true`. Reimporte verändern diese Einstellung nicht.
Das Ressourcenformular speichert sie unabhängig von `is_public` und den privaten Kontofreigaben.
`readableResourceCondition(userId, 'api')` kombiniert fertigen Import, öffentliche Sichtbarkeit oder
einen gültigen persönlichen Grant und die API-Freigabe. Versionierte Ressourcenabfragen verwenden
immer diesen Kanal, auch bei Same-Origin-Anfragen oder einem persönlichen API-Schlüssel. Der
Reader-Kanal bleibt unverändert; Origin-/Fetch-Header sind keine Ausnahme von der API-Lizenzgrenze.

Dies umfasst Ressourcenlisten, Kapitel, Suche, Strong-Statistiken/Vorkommen, die automatische Lexikon-
und Originaltextauswahl sowie Bibeltext in Sammlungen und Markierungsübersichten. Teilmarkierungen
prüfen ihre eigene Quellübersetzung im Text-Join; gesperrter Text bleibt `null`, die gespeicherte Stelle
bleibt erhalten. Sammlungen mit ausdrücklich nicht verfügbarem `bible` behalten ihre Referenzen ohne
Ersatzübersetzung. Eigene Dokumente und Kommentare bleiben eigene Inhalte und werden nicht umgeschrieben.
API-Auswahlen verwenden keinen globalen Reader-Ressourcencache; ressourcenhaltige Antworten sind
`private, no-store`, damit ein geänderter Zugriff bei der nächsten Anfrage erneut geprüft wird.

Versvorschauen und Zitate verwenden intern `/api/reader/bibles/[bible]/[book]/[chapter]` und die
minimalen Reader-Ressourcenlabels unter `/api/reader/resources`. Der gemeinsame Kapitel-Handler
bekommt den Zugriffskanal explizit vom jeweiligen Endpunkt; interne Endpunkte übernehmen niemals
private Grants eines API-Schlüssels. Die API-Einstellung ist keine Zusage gegen das Kopieren von
rechtmäßig im Reader ausgelieferten Texten.

## Native Akribos-App

Das eigenständige Flutter-Repository liegt neben diesem Checkout unter `../akribos-app`.
Der Notizeditor wird auf ausdrücklichen Nutzerwunsch unter `/app/editor/[id]` als
isolierte HTTPS-Seite in einer System-WebView eingebettet. Er verwendet dieselbe
`DocumentEditor.svelte`, Tiptap-Erweiterungen, Markdown-Konverter und revisionierte
Speicherqueue wie der Browser. Diese Route ist keine Authentifizierungsausnahme:
gültige Session und Dokumentbesitz bleiben erforderlich. Root-Layout, Client-Hook
und Browser-Tab-Initialisierung dürfen hier keine Browser-Arbeitsbereiche auflösen,
anlegen, wiederherstellen oder Reader-Cookies schreiben. Auch Datenabrufe der Route
bleiben isoliert. Kein SiteHeader oder globales Reader-Kontextmenü.
Die Einbettung besitzt ein enges versioniertes Nachrichtenprotokoll für Speichern,
Lesemodus, Entwurfssicherung und native Navigation. Ausstehende Saves müssen vor
nativer Navigation bestätigt sein; Konflikte und Fehler verhindern das Verlassen.
Die App überträgt die Session ausschließlich an den nativen Cookie-Store mit
HttpOnly/Secure, niemals über URL oder JavaScript. Details stehen in
`docs/native-app-api.md`; eine WebView schafft keine Offline-Verfügbarkeit der Seite.
Die App richtet sich ausschließlich an normale Nutzer auf Android-/iOS-Smartphones und Tablets;
Verwaltung, Ressourcenimporte und reine Adminaktionen sind nicht Teil des App-Protokolls.
`/api/app/bootstrap`, `/api/app/page` und `/api/app/action` bilden das versionierte First-Party-
Protokoll für native Geräte. `x-akribos-app: 1` kennzeichnet ausschließlich das Protokoll, niemals
eine Berechtigung. Identität und private Freigaben stammen weiterhin aus der normalen Sitzung.
Die öffentliche `/api/v1`-Lizenzgrenze bleibt unverändert; die App verwendet den Reader-Kanal.

`src/lib/server/app/routes.ts` erlaubt Seiten und Aktionen ausdrücklich. Neue Web-Aktionen werden
nicht automatisch freigegeben. Der Adapter ruft die bestehenden Load-/Action-Funktionen mit der
ursprünglichen Route, URL und den Parametern auf, damit Besitz, Revisionen, Workspace-Versionen,
Validierung und Ratelimits dieselben bleiben. Verwaltungsrouten und reine Adminaktionen bleiben
auch für Administratoren im App-Protokoll gesperrt. Alle Antworten, einschließlich
Fehlern und Redirect-Umschlägen, sind `private, no-store`. Fremde Origins und Cross-Site-Anfragen
werden abgewiesen; es gibt keine allgemeine CORS-Freigabe oder beliebige Proxy-Zieladresse.

Die aktuelle App sendet zusätzlich `x-akribos-reader-mode: local`. Nur zusammen mit
`x-akribos-app: 1` aktiviert dies im Adapter den gerätelokalen Reader: Bootstrap und Layout
übernehmen keine Konto-/Session-/Cookie-Arbeitsbereiche und liefern keine benannten Ansichten.
Reader-GETs und Strukturaktionen schreiben weder Workspace noch Lesestellen-Cookies; Aktionen
geben weiterhin validierte URL-Snapshots zurück, aber immer detached und ohne Schreibversionen.
Auch mit mitgesendeten alten Versionsfeldern bleibt der Modus schreibfrei. Benannte Workspace-
Seiten sowie deren REST-Verwaltung/View/Follow sind in diesem Modus gesperrt. Die App speichert
Tabs, Gruppen und Stellen selbst pro Gerät, Server und Konto. Ohne die beiden Header bleibt
bestehendes Web-/Altclientverhalten erhalten. Die Header erteilen keinerlei Ressourcenrechte;
Kontositzung, aktuelle Grants und Dokumentrevisionen bleiben verpflichtend.

Die native E-Mail-Anmeldung verwendet den getrennten HttpOnly-Cookie `app-email-login` mit Pfad
`/api/app`; der Adapter übersetzt ausschließlich diesen Cookie für die bestehenden Anmeldefunktionen.
Das Web-Challenge-Cookie unter `/login` und der normale Sessioncookie bleiben unverändert. Native
Multipart-Anfragen senden den tatsächlichen Server-Origin und bleiben durch den vorhandenen
CSRF-Schutz geprüft. Binäre Dokumentdownloads und Anlagen behalten ihre bestehenden Endpunkte.
Protokoll und Prüfungen stehen in `docs/native-app-api.md`.

Erfolgreiche native Offline-Paketabrufe (V1-Werke und V2-Lexika) geben die exakte
UTF-8-Länge ihres unkomprimierten JSON-Bodys als `x-akribos-package-bytes` zurück.
Die App verwendet diese Länge für den Fortschritt auch bei HTTP-Kompression.
Lizenz-, Sitzungs- und Cache-Grenzen gelten weiterhin für den gesamten Abruf.

Android-App-Links verwenden `static/.well-known/assetlinks.json`: ausschließlich die öffentliche
SHA-256-Zertifikatskennung der tatsächlich ausgelieferten APK und deren Paket-ID, niemals den
Signierschlüssel. Die Datei muss unter `https://akribos.de/.well-known/assetlinks.json` als JSON ohne
Anmeldung und ohne Redirect verfügbar sein; der Reader-Catch-all darf sie nicht zur Suche umleiten.
Bei zusätzlicher Store-Signatur die tatsächlich installierte Signatur ergänzen, bestehende gültige
Zuordnungen nicht versehentlich entfernen. Die Zuordnung erteilt keinerlei Ressourcen-/Kontozugriff.
iOS benötigt separat eine echte signierte Application-ID und `apple-app-site-association`; solange
kein Apple-Team/App-ID-Präfix feststeht, keinen erfundenen AASA-Eintrag veröffentlichen.

## Neuigkeiten und Newsletter

Die Änderungshistorie unter `/news` zeigt Gästen im Browser veröffentlichte GitHub-Releases.
Das Konto ergänzt redaktionelle Hinweise und teilt den expliziten Lesestatus zwischen Web und App.
Nur der erste sichtbare Eintrag der gemeinsamen Historie kann ungelesen sein. Maßgeblich sind
`published_at DESC, id DESC` über alle Seiten, Web- und App-Releases sowie manuelle Beiträge.
Die native App übermittelt ab 1.0.1 je Anfrage `x-akribos-installed-version` (X.Y.Z).
Vor Sortierung, Seitenzählung, Direkteinstieg, Ungelesen-Hinweis und Lesebestätigung
filtert `visibleNews` App-Releases anhand dieser Obergrenze. Ohne gültige Version gilt
in der App 0.9.0 als erste Version mit Neuigkeiten. Der Browser behält das gesamte Archiv.
Die native Historie enthält nur redaktionelle Hinweise und passende App-Releases.
Web-Releases bleiben in der App auch bei alten Clients, im Ungelesen-Hinweis und bei `read` ausgeschlossen.
Die Grenze gilt pro Anfrage und wird nie am Konto gespeichert. Sie erteilt keine Rechte.
Erst nach der Auswahl des neuesten sichtbaren Beitrags die Lesebestätigung prüfen. Das Archiv liefert auch für bestehende Konten
`read: true`, ohne alte Lesebestätigungen anzulegen oder zu löschen. Nur ein expliziter POST
bestätigt genau die angezeigte ID. Zwischenzeitlich veröffentlichte Einträge bleiben ungelesen.
Beim Abgleich in `src/lib/server/news/releases.ts` bleibt die Identität je Repository und
GitHub-Release-ID erhalten. Auch beim Rückzug bleiben Lesebestätigungen bestehen.
Nur manuelle Beiträge aus `/admin/news` dürfen in den Versand. Die Vorschau und der Versand
verwenden `src/lib/mail/newsletter.ts`. Die Aktion `?/preview` speichert nichts und nur
die Zustellung erhält den persönlichen Abmeldetoken.
Veröffentlichen löst keine E-Mail aus. Eine gesonderte Versandaktion stellt je Beitrag einmalig
aktive, bestätigte Abonnenten in eine dauerhafte Warteschlange. Bestehende und neue Konten
beginnen ohne Newsletter. Ein Abmeldelink betrifft genau ein Abonnement und wird erst per POST
wirksam. Eine neue Anmeldung macht frühere Abmeldelinks und Versandaufträge unwirksam.
Der Worker bedient gleichzeitig wartende Newsletter reihum, auch über Batchgrenzen hinweg.
Vor Übergabe an Brevo prüft der Worker Kontosperre, Bestätigung und Abonnement erneut. Nach einem
unklaren Übertragungsergebnis erfolgt kein automatischer Zweitversand.

## Anmeldung und Registrierung

`/login` fragt zuerst nur die normalisierte E-Mail-Adresse ab; `/register` führt in denselben Ablauf.
Ein vorhandener `users.password_hash` zeigt danach das Passwortformular. `NULL` bedeutet Anmeldung
per E-Mail. Neue Konten entstehen erst nach erfolgreicher Bestätigung, einschließlich der erstmaligen
Bootstrap-Admin-Zuordnung. Bestehende Aktivierungslinks für Passwortkonten bleiben gültig.

`email_logins` verbindet einen zufälligen Link und einen sechsstelligen Code mit derselben 15 Minuten
gültigen Anmeldung. Nur der Link-Hash und ein mit `SESSION_SECRET` geschützter Code-HMAC werden
gespeichert. Der Code gehört zum zufälligen HttpOnly-Cookie `email-login`, nicht zu einer frei
änderbaren E-Mail-Adresse im Bestätigungsformular. Nach fünf Fehlversuchen sind beide Wege gesperrt;
erneuter Versand ersetzt beide. Versand und Einstiegsabfragen sind je Adresse und IP begrenzt.
Die bewusst unterschiedliche Passwort-/Code-Oberfläche verrät den Anmeldeweg einer Adresse.

Link-GETs lesen nur und zeigen die zu bestätigende Adresse. Erst ein expliziter POST verbraucht die
Anmeldung; Mail-Vorschauabrufe dürfen weder Konto noch Session anlegen. Verbrauch, Kontoerstellung
und Session schreiben in einer Transaktion. E-Mail-Sperren serialisieren Verbrauch, erneuten Versand
und Passwortsetzung; geänderte Passwörter, gelöschte oder gesperrte Konten werden erneut geprüft.
Passwortsetzung verlangt nur bei vorhandenem Passwort dessen Bestätigung und prüft den zuvor
gelesenen Hash erneut, damit parallele Formulare kein inzwischen gesetztes Passwort überschreiben.
Ausstehende E-Mail-Anmeldungen werden dabei ungültig. Anmeldeseiten sind `private, no-store` und
`noindex`; Anmeldelinks werden in langsamen Request-Logs geschwärzt. Weiterleitungsziele bleiben
lokale Pfade; ohne explizites Ziel führt jede Anmeldung über `/` zur Bibelansicht.
Die dokumentweite Referrer-Policy darf nicht `no-referrer` sein. Browser-Formular-POSTs senden sonst
`Origin: null` und werden von SvelteKits CSRF-Schutz abgewiesen.

Die native App verlinkt fest auf `/datenschutz#konto-loeschen`. Erhalte diesen Anker als Einstieg
zum Löschformular. Die Browser-Anmeldung für dieses Ziel akzeptiert bestehende Konten und kehrt
zum Anker zurück. Die Löschaktion erfordert die gültige Browsersitzung und die Bestätigung für das
angezeigte Konto. Lösche Konto, Sitzungen und zugehörige Daten transaktional unter derselben
E-Mail-Sperre wie beim Anmelden. Für die Selbstlöschung eines Administrators muss ein weiteres
aktives Administratorkonto vorhanden sein.

## Lesepläne und gemeinsamer Lesefortschritt

Unter `/leseplaene` und in der Leseansicht verwenden Web und App dasselbe Konto. Der private
Endpunkt `POST /api/reading-plans` verarbeitet nur die aktive Sitzung und den passenden
Kontokontext. Gastpläne bleiben lokal bis zur ausdrücklichen Übernahme. Ältere Kontopläne werden
beim ersten Öffnen automatisch übernommen. Cache und ausstehende Aktionen gehören immer zum
jeweiligen Konto. Bestätigte Aktionen werden auch nach verlorener Antwort nicht erneut ausgeführt.
Abschnittsindizes sind nullbasiert. Die App rechnet lokale Kalendertage in diese Indizes um.
Niemals den kompletten Stand eines Gerätes über den eines anderen schreiben. Die Web Locks im
Browser schützen nur die kurzen lokalen Aktualisierungen. Das Protokoll und seine Grenzen stehen
in `docs/native-app-api.md`. Die Tabelle `reading_plan_libraries` wird mit dem Konto gelöscht.

Ein Tagesabschnitt öffnet sich bevorzugt im aktiven Bibel-Tab der fokussierten Kachel und
übernimmt die bestehende Übersetzung, Kachelanordnung und Tabgruppen. Fehlt dort eine Bibel,
nutzt der Reader einen vorhandenen Bibel-Tab, bevor er einen neuen öffnet.
Die Dauer ist ein fester Kalenderzeitraum ab dem Startdatum. `weekdays` folgt ISO 1–7 (Mo–So).
Alte Pläne ohne dieses Feld erlauben alle Tage. Die Abschnitte verteilen sich auf die gewählten
Wochentage im Zeitraum. Erst ab dem ersten Lesetermin erscheint die kompakte Zeile im Bibeltext
für einen unpausierten Plan mit offenen Abschnitten. Unter mehreren laufenden Plänen hat der
ausgewählte Vorrang. `Portion.day` zählt Kalendertage ab dem Startdatum, `done` speichert die
nullbasierten Abschnittsindizes. Die Auswahlregeln und Tests liegen in `src/lib/reading-plans/`.

Die Leseplanzeile zeigt außerhalb des Tagesabschnitts „Zum Abschnitt“ und darin nur „Gelesen“.
„Gelesen“ aktualisiert den Fortschritt ohne Navigation. Den Sprung zum ersten Kapitel führt der
Reader höchstens einmal gleichzeitig aus, damit ein Doppelklick keine zweite Arbeitsbereichsänderung
mit einer inzwischen veralteten Ansicht startet.

Beide Ansichten halten das bewusste Abhaken mit dem UTC-Zeitpunkt in `completedAt` je Abschnitt
fest. Das Zurücknehmen löscht diesen Eintrag. Ältere Haken bleiben undatiert. Geteilte Links
übertragen die Vorlagendaten einschließlich Wochentagen. Fortschritt und Verlauf bleiben privat.

## Reader-Architektur

Der zentrale Reader ist `src/routes/[...reference]/+page.svelte`; sein Server-Load und seine Form Actions
liegen in der gleichnamigen `+page.server.ts`. Die REST-Nachladung für Endless Scrolling erfolgt über
`src/routes/api/reader/[book]/[chapter]/+server.ts`.

Die Root-Route `/` zeigt Gästen die Landingpage mit Intro und einem direkten Link nach `/Joh1`.
Bei einer direkten Navigation über diesen Link überspringen Gäste den automatischen Tourstart
auf diesem Gerät. Die Tour bleibt im Reader-Menü verfügbar. Angemeldete Leser öffnen den auf
diesem Gerät ausgewählten Snapshot mit dessen fokussierter Lesestelle oder beginnen bei
Johannes 1. Das Akribos-Logo verlinkt auf `/`. Ein altes, ungebundenes `location`-Cookie
darf keine inzwischen anders gewählte oder auf einem anderen Gerät geänderte Ansicht überschreiben.
Echte Nutzerscrolls speichern die Lesestelle automatisch und halten zusätzlich vor dem URL-Debounce
einen kontogebundenen Resume-Hinweis in `sessionStorage`. Dieser enthält die tab-lokalen Auswahl- und
Inhaltsversionen. Nach vollständiger Navigation darf nur eine passende lokale Ansicht ihre Referenzen
über die versionierte View-API wiederherstellen; fremde/detached URLs schreiben keinen Resume-Hinweis.
Ein Browser-weites `reader-resume`-Cookie wird nicht mehr verwendet. Der Header-Logo-Link und ein
vollständiger Root-Aufruf führen damit zur Ansicht dieses Browser-Tabs zurück.
Die Landingpage ist auch über `/about` erreichbar und verweist für Suchmaschinen auf `/`.
Sessionabhängige Root-Antworten sind `private, no-store`.

Der Logos-artige Arbeitsbereich wird als `ReaderWorkspace` in `src/lib/reader/workspace.ts` modelliert:
Eine von acht festen Anordnungen enthält höchstens vier sichtbare Kacheln, jede Kachel beliebig viele
Ressourcen-Tabs und genau einen aktiven Tab. Leere Kacheln sind erlaubt. Beim Wechsel auf weniger
Kacheln werden alle Tabs der entfallenden Kacheln in die letzte verbleibende übernommen; beim Erweitern
werden zuerst inaktive Tabs verteilt. Kein Layoutwechsel darf einen Tab schließen. Die Layoutgrößen
werden je Anordnung separat gespeichert. `MAX_READER_TABS` ist ausschließlich eine Missbrauchsgrenze,
keine bewusst sichtbare Produktgrenze.

Ohne gespeicherten Workspace und ohne migrierbare alte Spaltenauswahl richtet sich die erste Ansicht
nach der Fensterbreite: unter 768 CSS-Pixeln eine, ab 768 zwei, ab 1200 drei und ab 1920 vier Spalten.
Die Werke folgen der Reihenfolge Bibel, Kommentar, Lexikon, Parallelstellen, je Kategorie gemäß
`sortOrder`, alle in Tabgruppe A. Fehlende Kategorien werden mit weiteren Bibeln aufgefüllt;
es entstehen höchstens so viele Kacheln wie ausgewählte Werke. Die erste Ressource ist immer eine Bibel.
Das Root-Layout meldet die grobe Breitenklasse im Cookie `reader-initial-columns`. Solange sie bei
einem Erstbesuch fehlt, zeigen Server-Loads nur eine vorläufige Bibelkachel und speichern oder
kanonisieren diese noch nicht. Nach der einmaligen Client-Navigation wird der passende Standard
regulär gespeichert; die Tour wartet darauf. `app.html` setzt vor dem ersten Paint die Bootstrap-
Markierung und verbirgt nur vorläufige Ansichten (`data-reader-pending`). Das Layout schreibt den
Breitenhinweis vor dem tab-lokalen Nachladen und zeigt die Ansicht erst nach dessen Abschluss.
Ohne JavaScript bleibt die Bibelkachel sichtbar und bedienbar; der eingebettete App-Editor bleibt ausgenommen.
Die vorläufige Reader-Antwort ist `private, no-store`. Gespeicherte Konto-/Cookie-Workspaces,
alte `columns`-/`reader_columns`-Auswahlen und geteilte URL-Ansichten haben immer Vorrang;
Fenstergrößenänderungen ordnen einen bestehenden Arbeitsbereich nie automatisch neu an.

Bei Konten enthält `saved_reader_workspaces` den gemeinsam gespeicherten benannten Stand; die laufende
Ansicht stammt aus der Browser-Tab-Arbeitskopie in `reader_browser_tabs`. Das
Workspace-JSON in `users.reader_workspace` bleibt eine Legacy-/Kompatibilitätsprojektion; es darf
keine andere Geräteauswahl bestimmen. Gäste speichern ihren Workspace weiterhin kompakt und
Base64url-kodiert im Cookie `reader-workspace`. `reader_columns` und das alte `columns`-Cookie bleiben
eine auf fünf eindeutige Ressourcen begrenzte Projektion für ältere Clients. Eine bestehende Auswahl
wird verlustfrei migriert: höchstens vier Spalten werden Kacheln, eine alte fünfte Spalte wird ein
weiterer Tab in der vierten Kachel.

Benannte Arbeitsbereiche enthalten kanonischen Reader-URL-Zustand inklusive Suchen/Notizfiltern und
Trennergrößen. Diese Inhalte und Namen gehören zum Konto und stehen auf allen Geräten zur Verfügung.
Die aktive Auswahl und vollständige Arbeitskopie gehören dagegen zum Browser-Tab in
`reader_browser_tabs`, einschließlich eigener Auswahl- und Inhaltsversionen. Ein zufälliger Schlüssel
liegt in `sessionStorage` und wird ausschließlich als `x-reader-browser-tab` an gleichursprüngliche
Fetch-Anfragen gesendet. Der Server bindet ihn immer an die gültige Anmeldesession; er ist keine
Berechtigung und erscheint nie in geteilten URLs. Web Locks trennen duplizierte Tabs mit kopiertem
`sessionStorage`; ohne Web Locks erhält jedes Dokument einen neuen Schlüssel und übernimmt einmalig
die vorherige Arbeitskopie derselben Session. Ein wirklich neuer Tab übernimmt hingegen die zuletzt
ausgewählte benannte Ansicht aus `sessions.active_reader_workspace_id`. Bereits offene Tabs bleiben
unverändert. Ohne JavaScript bleibt die bisherige Session-Auswahl als Rückfall erhalten.
Der kontogebundene HttpOnly-Cookie ist nur ein geprüfter Hinweis nach erneuter Anmeldung. Ein
Request-Resolver hält Layout, Header, Reader und Root auf derselben tab-lokalen Auswahl; das Menü
berechnet `isActive` daraus. Fremde URL-Ansichten initialisieren weiterhin keinen benannten Stand.
Layout und Reader laden parallel. Das Layout schreibt seine Kompatibilitätscookies sofort nach
dem gemeinsamen Workspace-Abruf und vor dem Warten auf zusätzliche Daten wie die Webversion.
Sonst kann ein verzögerter Layout-Load die neue Gast-Lesestelle eines Reader-Redirects überschreiben
und nachfolgende Tab-Änderungen als fremde Ansicht behandeln.

Automatische Scroll-, Such- und Filteränderungen speichern die lokale Arbeitskopie und veröffentlichen
nur dort veränderte Felder im benannten Stand, sofern die Ressourcenanordnung noch übereinstimmt.
Andere aktuelle Suchen, Stellen und Trennergrößen bleiben erhalten; ein Wortstudien-Kontext wird als
Einheit veröffentlicht. Hat ein anderer Tab die Anordnung verändert, überschreibt bloßes Weiterlesen
sie nicht; die Leseposition wird aber weiterhin übertragen: auf alle Tabs derselben A–E-Tabgruppe,
bei ungekoppelten Tabs nur auf dieselbe Ressource an derselben Koordinate oder deren eindeutigen
ungekoppelten Tab. Koordinaten allein identifizieren in fremden Anordnungen keinen Tab.
Eine explizite Strukturänderung veröffentlicht eine vollständige konsistente Anordnung.
Änderungen desselben Feldes folgen der zuletzt gespeicherten expliziten Änderung. Andere offene Tabs
behalten Anordnung, Suchen und Filter ihrer Arbeitskopie, ohne Konfliktmeldung durch fremde
Änderungen. Nach jedem vollständigen Laden und beim erneuten Sichtbarwerden übernehmen sie jedoch
über `POST /api/reader/workspaces/[id]/follow` die anderswo veröffentlichten Lesepositionen nach
derselben Zuordnung; zuvor werden eigene ausstehende Positionen gespeichert. Der Abgleich ist durch
dieselben Auswahl-/Inhaltsversionen geschützt und findet bewusst nicht in Reader-GETs statt, weil
eine Dokumentnavigation den Browser-Tab-Schlüssel nicht mitsendet und nachfolgende Aktionen sonst
als detached gelten würden. Erst der Klick auf den aktiven Menüeintrag lädt den gesamten benannten
Stand einschließlich Anordnung erneut. Er verwirft ausstehende Workspace-Timer,
wartet laufende Workspace-Anfragen ab und lässt Dokumentänderungen weiterhin regulär speichern.

Nach einer vollständigen Navigation lädt `invalidateAll()` den tab-lokalen Kontext auch für Suche,
Markierungen und Sammlungen nach und erhält dabei Daten nativer Form Actions. Ein `goto()` an dieser
Stelle würde Erfolgs-/Fehlermeldungen und Importvorschauen verwerfen. Die Öffnungsroute
`/workspaces/[id]` ist davon ausgenommen: Ihre Aktivierungs-Action besitzt die Navigation.
Resume-Wiederherstellung und Aufnahme neuer Reader-Hinweise bleiben auf die Reader-Route beschränkt.

Neue Arbeitsbereiche kopieren die aktuell sichtbare Ansicht und werden anschließend geöffnet.

Reader-Mutationen sperren Nutzer, aktuelle Session, Browser-Tab und benannten Snapshot in dieser Reihenfolge. Sie prüfen
Eigentümer, gültige Session und drei vom Client mitgeführte Werte: `workspaceId`, `workspaceVersion`
und `workspaceContentVersion`. Diese Werte gehören ausschließlich zu Schreibanfragen, niemals zu
geteilten Reader-URLs. Die Auswahlversion steigt bei jeder Aktivierung, auch beim Wechsel A–B–A.
Die unabhängige `reader_browser_tabs.content_version` schützt die vollständige lokale Arbeitskopie
(einschließlich Suchen, Notizfiltern und Trennergrößen) vor konkurrierenden Änderungen desselben Tabs.
Die Inhaltsversion des benannten Stands ist davon getrennt. Unveränderte
Snapshots erhöhen sie nicht; die Verwaltungsrevision für Umbenennen/Löschen bleibt davon getrennt.
Ressourcenbereinigung verwendet den ursprünglichen Versionsstand für die Schreibprüfung.
Eine native Erstaktion ohne JavaScript darf den provisorischen Standard ohne Clientversionen nur
einmalig anlegen: Die Session hat noch keine Auswahl und Version 0, das Konto noch keinen benannten
Arbeitsbereich, und die Quellansicht entspricht exakt dem serverseitigen provisorischen Standard.
Diese Ausnahme wird unter denselben Sperren geprüft; bestehende Auswahlen verlangen immer Versionen.

Suchen und Sidecar-Filter verwenden dieselben Grenzen über
`PUT /api/reader/workspaces/[id]/view`. Erfolgreiche Antworten liefern die aktuellen Auswahl- und
Inhaltsversionen zurück. Der Client übernimmt sie nur für dieselbe Auswahl und serialisiert seine
Speicheranfragen; eine spät eintreffende Antwort darf keinen neu geöffneten Arbeitsbereich umdeuten.
Der aktuelle flache URL-Zustand bleibt zusätzlich in `page.state.readerState`. Unabhängige URL-Zweige
werden als `detached` behandelt und überschreiben keinen benannten Stand. Veraltete Schreibanfragen
liefern einen erklärten Konflikt. Beim ausdrücklich gewünschten Arbeitsbereichswechsel darf nur ein
bereits erkannter Workspace-Konflikt verworfen werden; ausstehende Dokumentänderungen und echte
Übertragungsfehler müssen weiterhin erfolgreich behandelt werden.

Der auf diesem Gerät aktive Arbeitsbereich lässt sich erst nach dem Wechsel zu einem anderen löschen.
Ist ein gelöschter Eintrag auf einem anderen Gerät geöffnet, wählt dessen nächster Zugriff unter Sperre
einen vorhandenen Ersatz und erhöht die Auswahlversion; alte Anfragen bleiben damit ungültig.
Namen sind pro Konto eindeutig; höchstens 100 Einträge sind erlaubt.

`/workspaces/[id]` ist ein schreibfreier Öffnungs-GET. Erst nach dieser Navigation (und damit nach dem
Flush ausstehender Dokumentänderungen) aktiviert eine Form Action den Eintrag für den aktuellen Browser-Tab und merkt ihn für neue Tabs.
Vorladen verändert weder Auswahl noch Auswahlcookie. Speichern und Öffnen prüfen Ressourcen erneut
gegen die für das Konto verfügbaren, fertigen Werke; weggefallene Tabs und Kontexte werden beim Öffnen
bereinigt und bei der nächsten Änderung fortgeschrieben.
Das Wiederherstellen offener Tab-Suchen lädt nur deren Ergebnisse und schreibt die bereits
kanonisierte URL nicht erneut: Vor der Initialisierung der Kapitelstreams wären Fokus und sichtbare
Referenzen sonst noch unvollständig und könnten die gerade geöffnete Momentaufnahme verändern.

Die aktuelle Reader-Adresse trägt zusätzlich eine lesbare Momentaufnahme aus wiederholbaren Parametern
von `src/lib/reader/url-state.ts`: `layout`, `tab`, `active`, `focus`, `lookup`, `source`, `sourceRef`,
`word`, `wordPosition`, `search`, `notesQuery`, `notesTag` und `notesFilter`. Tab-Koordinaten verwenden die Form `Kachel.Tab`, beispielsweise
`tab=1.2:SEEDDE:A:Joh3,16`. Die Parameter enthalten Layout, Kachel-/Tabreihenfolge, aktiven und
fokussierten Tab, die Stelle jedes Tabs, Tabgruppen, Lexikon-Kontext und die gerade sichtbare Tab-Suche.
Nur persönliche Trennergrößen und interne UUIDs bleiben außen vor. Damit stellen Reload,
Browser-Tab-Duplizieren und Linkkopie dieselbe Ansicht wieder her. Eine gültige fremde oder veraltete
URL-Momentaufnahme ist ein unabhängiger Zweig: Schon ihr GET
schreibt nie in Cookie oder Konto; nachfolgende Reader-Aktionen werden nur dauerhaft gespeichert, wenn
der URL-Workspace vor der Aktion noch semantisch dem gespeicherten Workspace entsprach. So kann ein
geteilter Link das persönliche Standardlayout nicht ersetzen. Ein Reader-Aufruf ohne gültige
Workspace-Parameter
startet dagegen bewusst aus dem gespeicherten Workspace, wird kanonisiert und darf ihn fortschreiben.
Alle Reader-Form-Actions und kontextuellen Links müssen diese Parameter mitführen und ihren neuen `readerState`
zurückgeben; Trennergrößen dürfen unabhängig davon als persönliche Präferenz gespeichert werden.

Workspace-Aktionen liefern zusätzlich immer den Pfad des anschließend fokussierten aktiven Tabs.
Clients übernehmen diesen Pfad auch bei Layoutänderungen, Werkwechseln und Wortstudien; der alte
globale Pfad darf keine unabhängige Tabgruppe überschreiben. Native HTML-Formulare erhalten nach
erfolgreicher Änderung einen 303-Redirect auf dieselbe berechnete Reader-Adresse. Das Stellenfeld
ist bereits beim Serverrendern befüllt. Suchbegriffe bleiben auch für inaktive Tabs im URL-Zustand;
deren Ergebnisse werden erst bei Aktivierung geladen. Inline-Verweise in Kommentar-Suchergebnissen
verwenden denselben kontextuellen Linkmechanismus wie der normale Kommentartext.

Jede aktive Ressource wird in einer eigenen `.flow-column` innerhalb ihrer `.reader-tile` gerendert.
Die Werkauswahl startet beim Ersetzen und Hinzufügen mit der Kategorie des aktiven Werks der
aufrufenden Kachel. Eine leere Kachel verwendet die erste verfügbare Kategorie. Die Suche wird
bei jedem Öffnen zurückgesetzt.

Jeder aktive Tab besitzt in `columnStreams` seinen eigenen Kapitelstream; die REST-Nachladung verlangt
deshalb immer `?resource=<id>` und liefert nie wieder einen globalen Mehrspaltenstrom. DOM-Schlüssel sind
`book:chapter` beziehungsweise für Verse `book:chapter:verse`. `flowColumns` enthält nur die
Scrollcontainer der aktiven (nicht leeren) Kacheln in Serverreihenfolge. Ein Kapitel vor oder hinter dem
jeweiligen Tab wird nahe der Scrollkante nachgeladen. Bereits geladene Streams, sichtbare Referenzen und
Scrollstände werden clientseitig nach Tab-ID zwischengespeichert: Ein Wechsel in nur einer Kachel darf
unveränderte Bibel-/Kommentarkacheln weder zurücksetzen noch deren Nachlade-API erneut aufrufen; ein
schon zuvor geöffneter Ziel-Tab verwendet ebenfalls seinen Cache, sofern das Zielkapitel darin liegt.
Auf schmalen Bildschirmen bleibt die Desktop-Anordnung gespeichert, wird aber nicht als zusätzliche
Oberflächenhierarchie gezeigt: Alle Ressourcen-Tabs sämtlicher Kacheln erscheinen in einer einzigen
flachen mobilen Tab-Leiste, und die Kachel des gewählten Tabs ist allein sichtbar.

Die Kopplung gehört zum einzelnen Tab, nicht zur Kachel. Erlaubt sind `A` bis `E` oder `null` für
unabhängiges Scrollen. Nur gerade aktive Tabs mit demselben Buchstaben synchronisieren einander. Beim
Aktivieren oder Verschieben behält ein Tab seine Tabgruppe (`linkSet`); neue Tabs erben die Gruppe des
zuvor aktiven Tabs
(beziehungsweise `A` in einer leeren Kachel), damit die bisher standardmäßig gekoppelte Leseansicht
erhalten bleibt.

Beim Ändern der Tabgruppe übernimmt der wechselnde Tab die vorhandene Stelle der Zielgruppe,
auch wenn deren bisherige Mitglieder alle inaktiv sind. Die Zielgruppe und die zurückbleibenden Tabs
der Quellgruppe behalten ihre Stellen. Nur beim ersten Tab einer bisher leeren Gruppe oder bei
„Keine“ bleibt die eigene Stelle erhalten. Der Wechsel verwendet den vor der Mutation gespeicherten
aktuellen Scrollstand; die Gruppenangleichung darf nie die alte Stelle des wechselnden Tabs verbreiten.
Die Action liest dafür die aktuelle URL-Momentaufnahme, ohne den möglicherweise noch älteren
Formularpfad erneut auf deren fokussierte Gruppe anzuwenden.

Jeder Tab besitzt außerdem eine eigene `reference`. Der zuletzt fokussierte Tab bestimmt die kanonische
Reader-Pfadstelle; Aktivieren stellt die gespeicherte Stelle des Tabs wieder her. Eine Buchstaben-Tabgruppe gleicht
die Referenz **aller** Tabs dieser Gruppe an, auch der inaktiven. Dadurch kann ein später aktivierter Tab
keine veraltete Stelle in die sichtbare Gruppe zurücktragen. Tabs mit anderem Buchstaben oder ohne
Tabgruppe behalten ihre eigene Stelle. `restoreSavedWorkspace()` repariert gespeicherte Stände mit
abweichenden Stellen innerhalb einer Gruppe über `alignReaderLinkGroups()` (fokussierter Tab vor dem
ersten aktiven Tab der Gruppe). Ohne diese Angleichung wiche die kanonische Reader-URL von der eigenen
Arbeitskopie ab; der Tab gälte dauerhaft als `detached` und verwürfe jede weitere Änderung still. Wird ein inaktiver Tab aktiviert, dessen Tabgruppe bereits in
einer anderen Kachel sichtbar ist, übernimmt er deren aktuelle sichtbare Stelle; seine eigene zuvor
gespeicherte Stelle darf die sichtbare Gruppe nicht verschieben. Der Client sendet diese Zielstelle
explizit mit, damit das auch vor der verzögerten URL-Persistierung gilt. Aktionen, die aus einer
konkreten Kachel kommen (insbesondere
Tab-Aktivierung und Strong-Klick), müssen den Quell-Tab und dessen sichtbare Referenz explizit mitsenden;
die kanonische URL beziehungsweise `focusedTileId` darf dafür nie ersatzweise verwendet werden, weil sie
während clientseitiger Interaktionen kurzzeitig zu einer anderen Gruppe gehören kann.

Beim Aktivieren eines Tabs derselben nicht-leeren Tabgruppe hat die sichtbare Stelle des bisherigen
Tabs derselben Kachel Vorrang, auch serverseitig vor einem veralteten `targetReference`. Strong-Klicks
übertragen die sichtbare Lesestelle als `currentReference` und den angeklickten Vers separat als
`sourceReference`: Nur letzterer wird zum Wortstudien-Kontext. Das Öffnen oder Wiederverwenden eines
Lexikons darf die Leseposition der Quellkachel und ihrer Tabgruppe nicht auf den angeklickten Vers setzen.

Die Buch-/Kapitelauswahl im Stellenfeld (`ReaderBookPicker.svelte`) verwendet sechs Spalten mit
44-Pixel-Quadraten und AT/NT-Reitern. Erst der Kapitelklick ruft dieselbe tabbezogene Navigation wie
das Stellenfeld auf; Bücher- und Reiterwechsel schreiben keinen Workspace. Lange Kapitelraster
blättern in Gruppen von 42 vorhandenen Kapiteln. `GET /api/reader/resources/[resource]/navigation`
liest reale Kapitel aus Versen, Kommentartexten beziehungsweise den Quellstellen von Parallelstellen,
niemals eine lückenlose Folge aus `resource_books.chapter_count`. Der Endpunkt prüft den Reader-Zugriff
frisch und antwortet `private, no-store`; API-Schlüssel erteilen hier keine privaten Freigaben.
Lexika behalten ausschließlich ihre Wortsuche. Ein Tab-/Werkwechsel schließt die Auswahl und verwirft
verspätete Antworten. Die Kategorien in `book-groups.ts` folgen der CSV-Vorlage aus Issue #323:
Klagelieder gehört zur Poesie, Hebräer zu den allgemeinen Briefen, Offenbarung ist eine eigene Gruppe.
Das Bibliothekssymbol öffnet die Werkauswahl; das offene Buch im Feld öffnet die Bibelbuchauswahl.

Das kompakte Feld in `ReaderTabToolbar.svelte` ist Stellenwahl und ressourcenbezogene Suche zugleich:
Eine Bibelstelle navigiert den Tab, Wörter und Strong-Nummern öffnen dagegen keine andere Route, sondern
eine Ergebnisansicht innerhalb genau dieses Tabs. `tabSearches` in der Reader-Seite hält diesen
vorübergehenden Zustand nach Tab-ID; der zugrunde liegende Kapitelstream und sein Scrollstand bleiben
dabei im DOM erhalten. `/api/reader/search` verlangt immer eine für den Leser verfügbare Reader-Ressource und liefert
für Bibeln entweder Volltexttreffer oder Strong-Vorkommen, für Kommentare Treffer aus
`commentary_entries`. Wort- und Strong-Suchen liefern zusätzlich die ungefilterte Buchverteilung;
Strong-Suchen außerdem Statistik und Übersetzungsformen des aktuellen Bibelwerks. `book` filtert nur
die Trefferliste und nicht das Diagramm. Ressourcen ohne indexierbaren Fließtext zeigen einen erklärten
Leerzustand. Ein Treffer setzt die Referenz dieses Tabs und kehrt dort zum Lesetext zurück; andere Tabs,
Layout und Pfadstelle bleiben während der bloßen Suche unangetastet, der Suchbegriff wird aber im
`search`-Parameter der URL mitgeführt. Der frühere Buch-/Kapitel-Dialog ist
entfernt. Nur Eingaben mit einer Ziffer werden als mögliche Bibelstellen interpretiert; ein bloßer
Buchname wie `Judas` (ebenso eine Anführungszeichen-Suche) bleibt deshalb eine Textsuche im Werk.

Jeder Ressourcen-Tab besitzt während der laufenden Reader-Sitzung eine eigene Vor-/Zurück-Historie
(`src/lib/reader/tab-history.ts`). Explizite Stellen, Suchansichten einschließlich Buchfilter/Ergebnisseite
und Lexikon-Eingaben sind einzelne Schritte. Echte Nutzerscrolls ergänzen je Leseabschnitt genau einen
veränderlichen Endpunkt hinter der expliziten Zielstelle; Zwischenverse und programmatische Ausrichtungen
erzeugen keine weiteren Schritte. Zurück/Vor spielt vorhandene Einträge ab, eine neue Navigation verwirft
den Vorwärtszweig. Die Historie bleibt clientseitig und wird weder geteilt noch im Konto gespeichert.
Reader-Mutationen liefern `tabOrigins` als Zuordnung der neuen URL-Tab-IDs zu den bisherigen IDs zurück;
die Komponenten melden strukturelle Mutationen vor der Navigation über `tab-history-navigation.ts`,
damit Verschieben, Schließen und Layoutwechsel die Historie auch bei mehrfach geöffnetem selben Werk
dem richtigen Tab zuordnen. Werkwechsel und Schließen verwerfen nur dessen Verlauf.

Lexika sind normale Reader-Ressourcen und können mehrfach als eigenständige Tabs geöffnet werden, auch
mehrfach innerhalb derselben Kachel. Dasselbe gilt für Bibeln, Kommentare und Parallelstellen; die
Werkauswahl darf bereits in der Zielkachel geöffnete Ressourcen deshalb nicht ausblenden. Ihr
tab-eigener `lookup` wird neben `reference` im Workspace gespeichert und von `findLexiconEntry()` immer
innerhalb genau der Tab-Ressource aufgelöst: Strong-Nummern exakt, Lemma/Umschrift erst exakt und dann
als Präfix. Lexikon-Tabs nehmen nicht am Kapitel-Endless-Scroll teil. Ein Klick auf ein Strong-Wort öffnet
die vollständige Wortstudie im Lexikon-Tab; eine separate Seitenleiste existiert nicht mehr. Der Tab
speichert Quellübersetzung, Klickstelle, Wort und optional die nullbasierte `wordPosition` als
`studyContext`. Die Position zählt ausschließlich getaggte Wortsegmente, rekursiv in Jesusworten;
mehrere Strong-Nummern eines Worts teilen eine Position. Sie entspricht `verse_words.position`,
nicht dem sichtbaren Wortindex für Markierungen. Der getrennte Versanfang übergibt deshalb seinen
getaggten Wortoffset. URL, Gastcookie, benannte Ansichten, Delta-Veröffentlichung und Tab-Historie
bewahren diesen Kontext gemeinsam; ein anderer Lookup löscht Wort und Position gemeinsam. Die
Strong-API prüft Quellressource, Vers, Wort, Strong und Position am gespeicherten Segment. Alte Links
ohne Position melden bei gemischten Wiederholungen ausdrücklich die Mehrdeutigkeit, niemals eine
angeblich bestimmte unsichere Auswahl. Historien-Replay prüft die Quellfreigabe erneut.
Grammatik wird unabhängig vom
gewählten Lexikon aus einem verfügbaren hebräischen beziehungsweise griechischen Ausgangstext ergänzt;
bei mehreren Quellen gewinnt ein tatsächlich vorhandener Morphologiecode und danach `sortOrder`;
Vorkommen, Buchverteilung und „Übersetzt als“ stammen dagegen exakt aus der Quellübersetzung, die auch im
Toolbar-Badge genannt wird. Existiert in derselben nicht-leeren A–E-Tabgruppe schon ein zur
Strong-Sprache passender Lexikon-Tab, wird der erste davon aktualisiert und aktiviert (`H…` verwendet
nur `hbo`, `G…` nur `grc`); ein Lexikon der anderen Sprache wird nie für die Suche wiederverwendet.
Andernfalls wird das erste passend sortierte Lexikon bevorzugt in einer anderen sichtbaren Kachel
desselben Sets ergänzt, ersatzweise in einer leeren beziehungsweise der Quellkachel. Bei `linkSet = null`
gilt nur die Quellkachel als Gruppe. Mehrere Lexika werden nie zu einem Eintrag verschmolzen.

Wichtige Scroll-Invarianten:

- Der aktuelle Vers trägt `aria-current="location"`. Seine Dekoration liegt am Spaltenanfang und
  reicht von der ersten bis zur letzten Textzeile, auch wenn ein Vers sich eine Zeile mit einem
  Nachbarvers teilt. Sie verwendet dieselbe layoutneutrale Zeichenebene wie die gespeicherten
  Markierungen und verblasst nach zehn Sekunden. Zeichenebenen-Updates, Schrift- und
  Größenänderungen starten die Frist nicht neu. Die semantische Lesestelle bleibt gesetzt.
- Im fortlaufenden Reader zeigen Geräte mit Hover die Strong-Unterstreichungen für den Vers
  unter dem Zeiger oder mit sichtbarem Tastaturfokus. Touchgeräte ohne Hover behalten den
  dezenten Hinweis an den bedienbaren Wörtern.
- Wenn in der ersten sichtbaren Textzeile nur noch das Ende eines vorher begonnenen Verses steht,
  bestimmt der erste auf derselben Zeile neu beginnende Vers die Lesestelle. `firstVisibleVerse()`
  prüft dafür die tatsächlichen Inline-Fragmente aus `getClientRects()`; eine gemeinsame Bounding-Box
  würde den vorherigen Vers bis zum Verschwinden der ganzen Zeile festhalten. Beginnt der bisherige
  Vers selbst auf dieser ersten sichtbaren Zeile, bleibt er die Quelle. Block- und Bereichseinträge
  behalten ihre bisherige Ankerlogik.
  Ein echter Quellscroll aktualisiert auch das Stellenfeld bereits ausgerichteter Zielkacheln;
  `lastAlignedElement` darf nur erneutes Scrollen überspringen, nicht diese sichtbare Referenz.

- Beim Schließen eines Ressourcen-Tabs bestimmt der **danach fokussierte aktive Tab** die Zieladresse
  der Action. Ein inaktiver Nachbar liefert niemals die Pfadstelle. Das Schließen sendet zusätzlich
  den gerade sichtbaren Quell-Tab und dessen aktuelle Referenz, damit auch ein Scrollstand vor dem
  URL-Debounce erhalten bleibt. Das Fortschreiben dieser Referenz darf den Fokus nicht auf eine andere
  Kachel verschieben.

- Nur echte Nutzerscrolls dürfen eine Spalte zur Quelle machen und die URL aktualisieren.
  Programmatische Ausrichtung läuft über `suppressProgrammaticFlowScroll(index)`. Die Sperre ist
  zwingend **pro Spalte**: Eine Interaktion darf nur die Sperre ihrer eigenen Spalte aufheben, weil
  verspätete Scroll-Events automatisch ausgerichteter Nebenspalten sonst die Quelle übernehmen.
- `syncFlowColumns()` richtet ausschließlich andere aktive Tabs derselben Tabgruppe am ersten sichtbaren
  `[data-verse-key]` aus. Die Ankerlinie liegt an der Unterkante des oberen Text-Fades, damit URL und
  Suchfeld nach einem echten Nutzerscroll bereits beim Eintritt eines Verses in den Fade zum nächsten
  Vers wechseln; rein programmatische Ausrichtungen dürfen eine explizite Kapitelreferenz dagegen nicht
  nachträglich um Vers 1 ergänzen. Zusammengefasste
  Versbereiche werden über `data-verse-end` berücksichtigt. Die anschließend persistierte Referenz wird
  im Workspace zusätzlich auf die inaktiven Tabs dieser Tabgruppe übertragen. Auch ein nur zur
  Ausrichtung aufgerufener Sync muss `visibleReferences[sourceIndex]` wieder auf den gefundenen
  Versanker setzen; `updateVisibleChapter()` allein würde die Versangabe entfernen und im Tab-Feld
  fälschlich nur das Kapitel anzeigen.
- Beim Voranstellen eines Kapitels müssen sowohl `scrollHeight` als auch `scrollTop` unmittelbar
  **vor** der DOM-Mutation (nach dem Fetch) gespeichert werden. So bleibt Touch-Momentum während des
  Fetches erhalten. Browser-Scroll-Anchoring kann `scrollTop` während `tick()` selbst verändern; eine
  Berechnung aus dem nachträglichen Wert kompensiert doppelt und erzeugt Sprünge.
- Die URL wird beim Lesen mit `replaceState` nachgeführt. `visibleReferences` koppelt diese Position an
  das Feld des jeweiligen Tabs, ohne eine Servernavigation auszulösen; nur die fokussierte Kachel darf
  dabei die kanonische URL bestimmen.
- Nach dem Aktivieren, Verschieben oder Hinzufügen eines Ressourcen-Tabs navigiert der Reader explizit
  zur gespeicherten Referenz des Ziel-Tabs. Die flache `replaceState`-URL allein ändert SvelteKits intern
  geladene Route nicht; ein bloßes Invalidieren würde deshalb wieder das ursprünglich geladene Kapitel
  anzeigen. `activateTab` liefert seine Ziel-URL serverseitig zurück, damit kein veralteter Client-Prop
  eine zwischenzeitlich gespeicherte Tab-Referenz überschreiben kann. Das Aktivierungsformular sendet
  außerdem `currentReference` aus `readerLocation`: So wird auch ein noch innerhalb des 200-ms-Debounce
  liegender Scrollstand zuerst auf alle Tabs seiner Tabgruppe übertragen, bevor das Ziel aktiviert wird.
- Nach einer echten Reader-Navigation müssen verzögerte Scroll-/Adressleisten-Timer und noch laufende
  Kapitel-Nachladungen verworfen werden; sie dürfen niemals den neuen Kapitelstream oder dessen URL
  verändern. Eine Navigation auf ein Kapitel ohne Vers setzt zusätzlich jede wiederverwendete
  `.flow-column` vor und nach dem Austausch des Kapitelstreams programmatisch auf `scrollTop = 0`;
  nur das äußere Fenster zurückzusetzen lässt sonst den Scrollstand der alten Stelle bestehen.
  Bei einem Kapitelsprung muss das Ziel deshalb am Anfang des Streams stehen. Ein nur weiter unten
  vorgeladenes Kapitel genügt dafür nicht. Versanker und gespeicherte Scrollpositionen eines Tabs
  dürfen den längeren Stream weiterhin verwenden. Auch bei unveränderter geladener Route muss ein
  ausdrücklicher Sprung aus einem anderen sichtbaren Kapitel den Text neu ausrichten.
- Fehlt der Vers im bereits geladenen Kapitel einer gekoppelten Spalte, löst die Synchronisierung
  keinen erneuten Kapitelabruf aus. Sonst lädt ein lückenhafter Kommentar nach jedem Vorladen
  des Folgekapitels beide Kapitel in einer Schleife.
- Vers 1 hat absichtlich keine sichtbare Versnummer. Die sichtbare `.flow-chapter-number` ist deshalb
  ein Link und öffnet über `onVerseNumberClick()` dasselbe `VerseMenu` für den ersten Vers. Sie darf
  nicht wieder in ein rein dekoratives `span` umgewandelt werden.

Die globale Sucheingabe ist auf allen Seiten aus der Top Bar entfernt, einschließlich Buch-/Kapitelwahl
und globaler Tastatur-Fokussierung. Im Reader bleiben außerdem die globale Kapitelüberschrift und
Kapitelpfeile entfernt; sein Header enthält nur die dezente Layoutwahl und Ansichts-/Kontofunktionen.
Die Reader-Kacheln nutzen die gesamte verfügbare Seitenbreite mit lediglich schmalen Außenabständen.

Im Kapitelstream steht vor jedem nicht leeren ersten Kapitel eine eigene Buchüberschrift. Sie gehört
zum Kapitel, nicht zur Nachladerichtung: Beim Voranstellen des vorherigen Buchs bleibt sie vor Kapitel 1
des aktuellen Buchs, und das Verkleinern des Kapitelfensters erzeugt keine falschen Buchanfänge.
`book-titles.ts` liefert Anzeigetitel für Deutsch, Englisch, griechisches NT und hebräisches AT anhand
der Ressourcensprache; unbekannte Sprachen verwenden neutrale OSIS-Kürzel mit `lang="und"`.
Reader-SSR und Kapitel-API liefern denselben Titel samt Sprache und Schreibrichtung. Referenzparser,
URL-Kürzel und der klickbare Kapitelzähler bleiben unabhängig davon.
Solange die Quellspalte die Buchüberschrift zeigt, erhalten gekoppelte Spalten deren sichtbaren
Abstand; erst darunter richten sie sich wieder am Versanker aus. Ein echtes Aufwärtsdrehen am oberen
Scrollrand lädt auch bei `scrollTop = 0` das vorherige Kapitel, da dann kein Scroll-Event entsteht.

Die allgemeine `--content-max-width` darf den Reader auch auf großen Bildschirmen nicht begrenzen;
bei geöffnetem Notizbereich füllen die Kacheln die verbleibende Breite neben diesem Bereich.
Das Konto-Menü ist mindestens 16 rem breit (am Viewport begrenzt), damit „Notizen & Ausarbeitungen“
einzeilig bleibt. Die Darstellung-Einstellungen zeigen keine Übersicht der offenen Reader-Ressourcen. Der Theme-Schalter
bleibt auf normalen Bildschirmen rahmenlos. Eine mittlere Viewport-Breite darf allein keine kontrastreiche
E-Ink-Darstellung aktivieren; Rahmen und deckender Hintergrund sind ausschließlich für `(update: slow)`
beziehungsweise `(monochrome)` gedacht.

Lexikon-Fließtext verwendet dieselbe Grundgröße von `1.125rem` wie Bibel-, Kommentar- und Dokumenttext und folgt der persönlichen
Leseschrift-Skalierung. Bibelzitate im Lexikon behalten dieselbe `--reader-text-size` wie der Reader.
Lexikon-Labels, Statistik und Bedienelemente verwenden dagegen feste `rem`-Größen wie die übrige
Oberfläche; sie dürfen die Leseschrift-Skalierung nicht erben oder verschachtelt vervielfachen.

Kommentar-Versüberschriften in alten, vollständig flach importierten Texten werden beim Rendern
nur als eigenständige Referenzsätze innerhalb des kommentierten Versbereichs erkannt (z. B.
„Phil 4:1. Zunächst …“). Inline-Zitate bleiben im Satz, vorhandene Absatzstrukturen haben Vorrang.
`renderCommentaryHtml()` gilt für Reader und Suchtreffer; es schreibt keine Importdaten zurück.
Neue Kommentarimporte übernehmen OSIS-Absatzmeilensteine (`div type="x-p"` mit `sID`/`eID`)
und Zeilenumbrüche (`lb`) vor der HTML-Bereinigung als erlaubte `p`-/`br`-Elemente.
Kommentarlinks verwenden die gemeinsamen hellen/dunklen Farben von `data-bible-reference-prose`.

Kommentare, Parallelstellen-Fließtext und Lexikonfelder ergänzen Bibelstellenlinks erst beim Rendern
mit `rewriteBibleReferenceLinks()` und `linkBibleReferences()`, ebenso Kommentar-Suchtreffer.
Grundlage bleibt das bereits beim Import bereinigte HTML; die Darstellung schreibt weder Text noch
Dokumentindex zurück. Vorhandene Strong-Links und Code bleiben erhalten. `verseHoverPopover` nutzt
die jeweilige Quell-/Standardbibel, während `readerContentLinks` Links einschließlich Kopieren und
Tastaturbedienung in den aktuellen Arbeitsbereich einbettet.

Wortdiagramme beschriften bis zu acht häufigste Wiedergaben außen mit Verbindungslinien; unter 0,5 %
liegende und weitere Wiedergaben werden als gezählter Rest zusammengefasst. Die Mitte nennt zuerst
die Zahl der Übersetzungsformen, danach die Gesamtvorkommen. Vom Server nicht gelieferte Wiedergaben
bleiben ein eigener Rest; ein `+` kennzeichnet die dann nur bekannte Mindestzahl der Formen. Tabelle
und Filter enthalten weiterhin alle gelieferten Formen. Buchkürzel stehen horizontal in versetzten
Zeilen (vier auf schmalen Kacheln), Bücher ohne Treffer sind grau und bleiben als Filter bedienbar.
Unter 360 Pixel Diagrammbreite stehen die vollständigen Beschriftungen unter dem Kreis, damit weder
die Wörter noch die mittige Zusammenfassung in schmalen Reader-Kacheln unlesbar werden.

Interaktive Oberflächen-Icons kommen aus `src/lib/components/Icon.svelte`: ein 24er-Raster, runde
Linienenden und einheitlich 1,8 Strichstärke. Auch `ResourceKindIcon.svelte` delegiert dorthin; neue
Bedienelemente dürfen nicht wieder eigene gefüllte SVGs oder Unicode-Ersatzzeichen einführen. Der
Dokumenttitel ist global in `src/routes/+layout.svelte` fest auf
`Akribos - Die Bibel präzise studieren` gesetzt; Unterseiten überschreiben ihn nicht.

Es existiert nur eine `VerseMenu`-Instanz für den ganzen Reader. Ein Klick übergibt Anker, Referenz,
Text und Highlight-Zustand an `openAt()`; so werden nicht hunderte Menüs und Formulare im Fließtext
gerendert. Highlights werden optimistisch in allen passenden Einträgen von `columnStreams`
aktualisiert, Listenmarkierungen im reaktiven `marks`-Set. Die Stellensammlungen sind beim Öffnen
des Versmenüs eingeklappt und zeigen bis zu zehn eigene oder geteilte Sammlungen nach `updated_at`.
Erfolgreiches Hinzufügen oder Entfernen rückt die Sammlung lokal nach oben, ohne den Lesetext
neu zu laden. Beim Aufklappen misst das Menü seine Höhe erneut.

`Menu.svelte` nutzt die Popover-API nur dort, wo der Browser sie hat, und fällt sonst auf ein
einfaches `position: fixed`-Element mit eigener Dismiss-Behandlung zurück: Die eingebauten Browser
von E-Ink-Readern sind älter als das Chrome 114, das `popover` gebracht hat. Deshalb darf JavaScript
dort nicht `matches(':popover-open')` fragen — ein unbekanntes Pseudo wirft einen `SyntaxError`, und
das Menü öffnet gar nicht — und die Sichtbarkeit darf nicht an `:popover-open` hängen, weil eine
Regel mit unparsbarem Selektor komplett entfällt und damit jedes Menü dauerhaft offen im Layout
stünde. Sichtbar macht die Klasse `open`, die `show()` synchron setzt, weil `place()` und `items()`
ein Menü mit `display: none` weder messen noch darin einen Fokus finden können. Unterstützte Popover
laufen bewusst als `manual`: Die gemeinsame Dismiss-Behandlung kann den aktuellen Anker vom
Außenklick ausnehmen, sodass ein zweiter Klick auf denselben Trigger zuverlässig schließt, statt das
Popover beim `pointerdown` zu schließen und mit dem nachfolgenden `click` sofort wieder zu öffnen.

Reader-Kacheln begrenzen auch ihre Headerflächen auf den gerundeten Kartenrahmen. Menüs müssen sowohl
im nativen Top-Layer als auch mit dem Fixed-Fallback darüber hinausragen können; Tastaturumrandungen
der randfüllenden Headerknöpfe liegen deshalb innen. Die Werkauswahl verankert sich an einem sichtbaren,
kompakten Knopf, niemals an einer die gesamte leere Kachel füllenden Klickfläche. Sie misst den Dialog
nach dem Rendern und bei Größenänderungen gegen den sichtbaren Viewport. Kategorien werden auf
schmalen Bildschirmen umgebrochen und bleiben ohne horizontales Scrollen erreichbar.

Eine Markierung (`verse_highlights`) gilt für den ganzen Vers in allen Übersetzungen
(`resource_id`, `start_word` und `end_word` sind `NULL`) oder für einen Wortbereich einer
Übersetzung (inklusive Grenzen ab 0). Pro Wort gilt genau eine Farbe. Die jüngste Änderung gewinnt.
`resolveHighlights()` in `src/lib/bible/highlight-layout.ts` dient der Kapitelantwort für Web und App,
der direkten Web-Vorschau und dem Speichern. Es teilt überschriebene Bereiche und verbindet angrenzende
Wortbereiche desselben Stils. Alte Überlagerungen werden in Schreibreihenfolge aufgelöst.
Ein GET schreibt nichts. Änderungen am Kapitel sperren die Kontozeile und speichern die
verbliebenen Bereiche der betroffenen Übersetzungen atomar.

Wird ein ganzer Vers in einer Übersetzung teilweise überschrieben, schließt
`verse_highlight_exclusions` diese Übersetzung von der gemeinsamen Farbe aus. Die Reststücke
erhalten eigene Wortgrenzen. Auch nach Löschen des letzten Stücks bleibt die Lücke frei.
Eine erneute Ganzversfärbung ersetzt betroffene Bereiche in lesbaren Übersetzungen und setzt
die Ausnahmen zurück. Gemeinsame Markierungen sind deshalb auch im Web nach Ressource
nachzuschlagen. Die Markierungsübersicht berücksichtigt die Ausnahme der gewählten Bibel.

Ein Wort entspricht einem Lauf ohne Leerzeichen in der von `segmentsToText()`
erzeugten Reihenfolge — `countVerseWords()`/`highlightSegment()` in `src/lib/bible/segments.ts` zählen
und färben danach, damit ein direkt angehängtes Satzzeichen zum selben Wort wie das Tag-Wort davor
zählt. `VerseMenu.openAt()` öffnet dieselbe Menü-Instanz für Verse und Auszüge. Ein
durchgehend vollständiger Bereich verwendet die übersetzungsübergreifende Versmarkierung
ohne Wortfelder, ein Auszug die beiden inklusiven Grenzen in genau einer Übersetzung.
`endVerse` benennt bei einem Bereich den letzten ausgewählten Datensatz. Ein bereits im
Druck zusammengefasster Vers darf allein durch seine Bereichsangabe keine weiteren Einträge
erzeugen. Die serverseitige Prüfung der Wortgrenzen in `setVerseHighlight()` bleibt erforderlich.
Für bereits gespeicherte übersetzungsspezifische Bereiche bleiben auch bei vollständiger
Abdeckung die originalen Wortgrenzen zum Bearbeiten und Löschen erhalten.
`VerseText.svelte`
erhält dafür optional `highlights` (Bereiche mit Farbe) und `wordOffset`; letzteres hält den
Wortindex über `splitVerseLead()`s Aufteilung in Vers-Anfang und -Rest hinweg konsistent.
`paintVerseMarkers` zeichnet aus den Browser-Textrechtecken des Bibeltexts pro markiertem Bereich
und tatsächlich umgebrochener Zeile einen Strich. Fußnotenzeichen gehören zum Strich ihres Worts,
auch bei vorhandenen Teilmarkierungen. Kopiertext, Wortindizes und Fußnotendialoge bleiben von der
Dekoration unabhängig. Der ResizeObserver beobachtet die Border-Box, weil ein vorangestelltes
Kapitel den oberen Innenabstand des Nachfolgers ändert. Größen-, Schrift- und Markierungsänderungen
lösen eine Neuberechnung aus. Bis zur Berechnung und bei deaktiviertem JavaScript zeigt der Browser
statische Farbflächen.
Die lokale Mausauswahl in `src/lib/reader/mouse-passage.ts` bindet eine Auswahl an das
gerenderte Kapitel einer Bibelkachel. `data-reader-word` verwendet die Anzeigeindizes von
`highlightSegment()`. Strong-Positionen zählen nur getaggte Wörter und sind davon unabhängig.
Direktes Ziehen wählt wortweise aus. Im Wortzwischenraum zählt an beiden Grenzen
das in Zugrichtung innen liegende Wort, auch bei Richtungswechsel, Umbruch und Griffen.
Beim ruhigen Halten gilt das nächstgelegene Wort. Fußnoten bleiben eigenständig.
Gedrückthalten auf einem markierten Wort öffnet den exakten sichtbaren Bereich dieser Übersetzung.
Sonst wählt Halten den ganzen Vers. Erneutes Halten im bereits gewählten
Bereich wählt ein Wort. Die beiden Griffe verändern dieselben Grenzen. Nur vollständige Verse
lassen sich per Klick um direkte Nachbarn erweitern. Ein Sprung löscht die Auswahl. Ein kurzer
Strong-Klick öffnet das Lexikon. Nach Ziehen oder Halten wird nur der zugehörige Klick abgefangen.
Das Menü öffnet beim Loslassen. Die temporäre Fläche über die CSS Highlight API ist unabhängig
von gespeicherten Markierungen. Kopieren und Notizzitate übernehmen den ausgewählten Text,
Sammlungen alle betroffenen Verse. Die native Touch-Auswahl, Tastaturbedienung und modifizierte
Links bleiben erhalten. Entscheidend ist `PointerEvent.pointerType` auch bei Hybridgeräten.

Stellensammlungen prüfen eingegebene Kapitel gegen den kanonischen Buchumfang. Ein Versbereich
innerhalb eines Kapitels wird vollständig und atomar übernommen; bereits vorhandene Verse bleiben
erhalten. Die Zeile der Sammlung serialisiert die Positionsvergabe bei parallelen Ergänzungen.
Eine neue Stellensammlung aus dem Versmenü verlangt einen getrimmten Titel mit höchstens 300 Zeichen.
Anlage und alle ausgewählten Verse werden in derselben Transaktion gespeichert. Beim Abwählen
in geteilten Sammlungen verschwinden im Reader nur die vom Server tatsächlich entfernten Stellen.
Fremde Beiträge anderer Mitglieder bleiben gemäß der bestehenden Berechtigungsprüfung erhalten.
`NoteEditor` sendet höchstens eine Anfrage gleichzeitig und bestätigt nur deren HTML-Momentaufnahme.
Später getippter Text bleibt sichtbar und ungespeichert. Die Kommentar-Action liefert dafür die
angelegte Kommentar-ID zurück; ein weiterer Save aktualisiert nur diesen Kommentar des gleichen
Autors, derselben Sammlung, desselben Vers-Eintrags und desselben Elternkommentars. Fehler erhalten
den Entwurf und erlauben erneutes Speichern.

`verse_comments` bleibt als Kompatibilitätstabelle und für `GET /api/v1/notes` erhalten, wird im Reader
aber nicht mehr geladen oder als grüne Inline-Bubble dargestellt. Auch die alte Kommentar-Erstellung im
`VerseMenu` ist entfernt; neue persönliche Gedanken sind ausschließlich einheitliche Dokumente. Der
idempotente Legacy-Backfill bleibt zwingend, damit bestehende Kommentare als private Dokumente
auffindbar sind und ein Rollback/API-Client die Quellzeilen weiterhin lesen kann. Stellensammlungen-Kommentare
sind davon unberührt und verwenden weiterhin `NoteEditor.svelte`.

## Einheitliche Notizen und Ausarbeitungen

Der frühere Oberflächenbegriff „Predigten“ heißt „Ausarbeitungen“. Die bestehenden Routen `/sermons`,
API-Werte `kind=sermon` und Tabellenbezeichnungen bleiben kompatibel. `documents.sermon_format` ist
zusätzlich genau eines von `sermon`, `home-group`, `bible-study`, `youth`, `children`, `other`; das Feld
„Format“ zeigt Predigt, Hauskreis, Bibelstunde, Jugendstunde, Kinderstunde oder Sonstiges. Alte und neue
Dokumente starten mit `sermon`. Formatänderungen sind eigentümergeprüft und revisioniert; beim Wechsel
in eine Notiz bleibt das Format als ruhende Metadaten erhalten. Markdown/YAML führt es als
`sermon.format` mit; alte Importe ohne dieses Feld bleiben gültig. Das Kanban-Board filtert mit
`format` zusätzlich nach diesen sechs Formaten. Der URL-Filter kombiniert sich mit Suche, Arbeitsstand,
Reihe und Jahr und bleibt beim Wechsel des Arbeitsstands erhalten; unbekannte Formate werden ignoriert.

Der explizite Typwechsel im Dokumenteditor (`changeKind`) speichert zuerst ausstehende Textänderungen,
prüft Eigentümer und Revision und sperrt dieselbe Dokumentzeile wie die Veröffentlichung. Veröffentlichte
Notizen müssen vor dem Wechsel explizit zurückgezogen werden. ID, Inhalt, Tags und Stellen bleiben
unverändert; Arbeitsstand, Datum, Serie und Durchführungshistorie bleiben bei Notizen als ruhende
Metadaten erhalten und werden beim Rückwechsel wiederverwendet. Autosave darf den Typ weiterhin nicht
ändern. Die Datenbank verlangt nur bei aktiven Ausarbeitungen einen Status, nicht mehr leere Metadaten der Ausarbeitung
bei Notizen. Das globale Menü heißt „Notizen & Ausarbeitungen“.

Die Notizbibliothek kann über `year` nach Erstellungsjahr gefiltert werden. Jahresgrenzen und
Datumsanzeige verwenden einheitlich `Europe/Berlin`; spätere Bearbeitungen ändern die Zuordnung nicht.
Der Jahresfilter wird vor Buchverteilung und Pagination angewendet und bleibt in Filter-, Ansichts-,
Seiten- und Rückkehrlinks erhalten. Die angebotenen Jahre folgen den übrigen Filtern außer dem
Buchfilter; ein ausdrücklich gewähltes Jahr bleibt auch bei leerem Ergebnis auswählbar.
Die Notizbibliothek liefert höchstens 24 Notizkarten je URL-Seite (`page`), nach allen Filtern
einschließlich der abgeleiteten Fließtextstellen. Suchergebnisse priorisieren vor der Seitenauswahl exakte Titel, die Wortfolge im Titel und
sämtliche Suchwörter im Titel in beliebiger Reihenfolge vor Fließtext- und Tagtreffern. Innerhalb
jeder Treffergruppe und ohne Suchbegriff folgt die Reihenfolge `created_at` absteigend, bei
gleichem Zeitpunkt der stabilen ID absteigend, bereits vor der Seitenauswahl. Bearbeiten ändert die
Position nicht. Karten, Listenansicht und Dokumentdetails zeigen das Erstellungsdatum zusätzlich zum
Änderungsdatum. Ungültige Seitennummern werden begrenzt; Filterlinks
setzen die Seite zurück, Seitenlinks erhalten alle Filter. Nur gekürzte Vorschautexte werden an den
Browser geliefert. Die aus gespeicherten Ankern und sichtbaren Fließtextstellen abgeleitete
Buchverteilung zählt jedes Dokument je Buch höchstens einmal; ihr `book`-Filter lässt die ungefilterte
Verteilung stehen. Sichtbare Fließtextstellen werden beim Schreiben kompakt in
`document_body_reference_indexes` fortgeschrieben. Dessen `parser_version` kennzeichnet die verwendete
Stellenerkennung; Änderungen daran erhöhen `DOCUMENT_REFERENCE_PARSER_VERSION`. Der idempotente
Startup-Backfill ersetzt fehlende und veraltete Indizes aller Notizen und Ausarbeitungen einschließlich
Papierkorb und läuft ebenso nach einer Backup-Wiederherstellung. Er sperrt die Dokumentzeilen je
100er-Batch, damit paralleles Autosave keinen veralteten Index erhält; Text, Revision, Zeitstempel,
manuelle Stellenanker und Veröffentlichungen bleiben unverändert. `pnpm db:reindex-documents` erzwingt
denselben Scan für alle Dokumente. Bibliotheks-GETs berechnen fehlende oder veraltete Indizes nur im
Speicher, schreiben weiterhin nicht und laden zunächst nur sortierte IDs und diesen
Index, anschließend vollständige Vorschaufelder ausschließlich für die höchstens 24 Einträge der
aktuellen Seite. `view=cards|list` schaltet URL-stabil zwischen Kachel- und Listenansicht. Die
Schlagworthierarchie startet eingeklappt. Die clientseitige Suche nach Tagpfaden
steht als `tagSearch` in der URL und zeigt Treffer samt Vorfahren automatisch; Leeren stellt den manuellen
Aufklappzustand wieder her. Editorlinks übernehmen die vollständige Bibliotheks-URL als `returnTo`.

Die Oberfläche kennt zwei Schreibbereiche: veröffentlichbare Notizen und Ausarbeitungen. Beide sind private
Arbeitskopien in `documents`; `kind` ist genau `note` oder `sermon`. Eine Veröffentlichung ist ein
Schnappschuss einer Notiz und kein eigener Dokumenttyp.
Jeder Zugriff auf Arbeitskopie, Tags und Stellenanker wird serverseitig mit `user_id` eingegrenzt; eine
erratene UUID ist niemals eine Berechtigung, und auch Administratoren dürfen fremde Entwürfe nicht lesen
oder veröffentlichen. `body_markdown` ist die portable Quelle. `body_html` und `plain_text` werden daraus
gemeinsam über `prepareDocumentBody()` abgeleitet und dürfen nicht einzeln fortgeschrieben werden. Das
interne Autosave-`PATCH /api/documents/[id]` verlangt die aktuelle positive `revision`; jede Mutation
(auch Tags und Stellen) erhöht sie, und veraltete Schreibversuche antworten mit `409 conflict`. Die
Revision ist nur optimistisches Locking, keine abrufbare Versionshistorie.

`document_passages` speichert inklusive, kanonisch sortierte Bereiche, die Kapitel- und Buchgrenzen
überschreiten dürfen. `resource_id IS NULL` bedeutet einen translationsunabhängigen kanonischen Anker;
eine gesetzte ID bindet die Beobachtung an genau diese für den Eigentümer verfügbare, fertige Bibel. Reader und Bibliothek
suchen per Intervallüberschneidung (`start <= queryEnd AND end >= queryStart`), nicht nur nach gleichen
Endpunkten. Beim Löschen einer Bibel verschiebt `deleteResource()` im selben Transaktionsblock sowohl
`verse_comments` als auch alle translationsspezifischen Dokumentanker auf die Pflicht-Ersatzbibel und
erhöht die betroffenen Dokumentrevisionen genau einmal. Das Ziel muss selbst eine öffentliche, fertige
Bibel sein; bereits dort vorhandene identische Anker werden zusammengeführt. Kanonische Anker und
bereits veröffentlichte Stellen-Momentaufnahmen bleiben unverändert. Kollidieren Quell- und
Zielkommentar derselben Person und Stelle, werden vor dem Zusammenführen der alten Kompatibilitätszeilen
beide Originale als getrennte Provenienz-Dokumente materialisiert. So verliert auch eine noch nicht
gelaufene Legacy-Nachmigration keinen der beiden Texte.

Stellenfilter in der Bibliothek und in `/api/documents` berücksichtigen zusätzlich zu gespeicherten
Ankern die sichtbaren Bibelreferenzen im Dokument-Fließtext. `documentBodyOverlapsPassage()` wertet
bereinigtes `body_html` aus, einschließlich alter Linkbeschriftungen, inline formatierter Stellen und
Kapitel-/Versbereiche; Code und Linkziele zählen nicht. Diese abgeleiteten Treffer sind kanonisch und
werden nur innerhalb bereits eigentümergeprüfter Dokumente ermittelt. Es gibt keine schreibenden GETs
und keinen Backfill manueller Stellenanker: Bestehende Importe funktionieren sofort, und entfernte Textreferenzen erzeugen
keine bleibenden Anker. Manuelle Anker bleiben ausdrücklich gespeicherte Bezüge. Die Reader-Sidecar-Bibliothek zeigt sowohl Notizen als auch Ausarbeitungen; die eigenständigen
Bereiche `/notes` und `/sermons` behalten ihre bisherige Trennung.

Tags sind pro Nutzer getrennte Hierarchien in `document_tags`; `/` trennt Pfadsegmente. Der
zusammengesetzte Eltern-Fremdschlüssel erzwingt denselben Eigentümer, `document_tag_links` enthält nur die
explizit gewählten Blatt-Tags, und ein Filter auf einen Pfad schließt seine Nachfahren ein.

Besucherseiten lesen ausschließlich `document_publications`, nie die veränderliche Arbeitskopie. Ein
explizites Veröffentlichen sperrt die Arbeitskopie und ersetzt atomar die vollständige aktuelle
Momentaufnahme (Titel, Exzerpt, bereinigtes HTML/Markdown, Autorname, Tags und Stellen); weitere
Autosaves werden erst durch erneutes Veröffentlichen sichtbar. Jedes aktive Konto darf eine **eigene**
aktive Notiz (`note`) mit nicht leerem Anzeigenamen veröffentlichen; eine
E-Mail-Adresse ist nie Autor-Fallback. Freigaben sind ausschließlich `unlisted` und über ihren
bestehenden Slug ohne Anmeldung abrufbar; das ist keine Zugriffskontrolle oder geheime Freigabe.
Öffentliche Notizübersicht und Atom-Feed sind entfernt und liefern `410 Gone`; die Sitemap enthält
keine Notizen. Alle Freigaben erhalten `noindex, nofollow` als HTTP-Header und HTML-Metadatum.
`robots.txt` lässt die bisherigen Freigabe-URLs weiterhin crawlen, damit Suchmaschinen die
410-/noindex-Antworten sehen und früher indexierte Seiten entfernen können.
Migration `0037_unlisted_note_sharing.sql` stellt bestehende `public`-Arbeitskopien und Schnappschüsse
auf `unlisted` um, ohne Link, Inhalt oder Autor zu ändern. Sie erhöht betroffene Dokumentrevisionen;
bisher aktuelle Schnappschüsse bleiben revisionsgleich, bereits veraltete bleiben veraltet.
Datenbank-Constraints und Form-/Repository-Validierung verbieten neue `public`-Werte. Persönliche Blogs
(#186) bleiben zurückgestellt.
Freigabe-HTML bleibt `private, no-store`, weil das globale Layout auch für Gäste Cookie-Präferenzen
enthält. Die cookie-freie Sitemap bleibt öffentlich mit `max-age=0, must-revalidate`.
Sobald eine Session aufgelöst wurde, erzwingt `hooks.server.ts` abschließend für
jede Antwort `private, no-store`. Dasselbe gilt ausdrücklich für private HTML-, JSON- und
Download-Antworten.

Migration `drizzle/0025_clever_agent_brand.sql` legt die Dokument-, Publikations-, Ausarbeitungsvorlagen- und
Durchführungshistorien-Tabellen an und enthält danach den
absichtlich handgeschriebenen Daten-Backfill: Jede bestehende Zeile aus `verse_comments` wird zu genau
einem privaten Dokument mit einem translationsspezifischen Einzelvers-Anker. Das bereits bereinigte
`comment_html` und die Quellzeile bleiben erhalten; `legacy_verse_comment_id` ist die eindeutige
Provenienz und macht Migration sowie `pnpm db:backfill-notes` wiederholbar. Letzterer Befehl erfasst
Legacy-Kommentare, die nach Migration 0025 entstanden oder aus einem Backup wiederhergestellt wurden.
Der Reader lädt oder bearbeitet `verse_comments` nicht mehr; `GET /api/v1/notes` behält exakt seine
vorherige `{ notes: [...] }`-Antwort inklusive Stellensammlungen-Threads; diese kollaborativen Threads werden
nicht in private Dokumente kopiert. Nach dem einmaligen Kopieren sind Legacy-Kommentar und Dokument
bewusst zwei unabhängige Arbeitskopien; spätere Änderungen werden nicht in beide Richtungen gespiegelt.

`GET /api/v1/documents` und `GET /api/v1/documents/[id]` sind bewusst nur lesend, benötigen eine Session
oder einen API-Key mit `personal`-Scope und geben ausschließlich eigene Arbeitskopien mit
`private, no-store` zurück. Schreibzugriffe bleiben vorerst bei der internen, sessiongebundenen
Autosave-Route und SvelteKit Form Actions.

Bibelstellen im Dokument-Fließtext werden bei der Darstellung automatisch verlinkt:
`findBibleReferences()`/`linkBibleReferences()` akzeptieren die gemeinsamen Buchnamen und Schreibweisen,
überspringen Code und erzeugen interne `.verse-ref`-Links. Nummerierte Abkürzungen erlauben zwischen
Zahl und Buchname dieselben Punkte/Leerzeichen wie Vollnamen (`2Sam`, `2 Sam`, `2. Sam`, auch geschützte
Leerzeichen); römische Nummern I–III benötigen einen Trenner. Die Nummer gehört immer zum vollständigen
Treffer, auch bei Bereichsenden und geerbten Folgestellen, damit `2. Sam 9,2` nie auf `Sam`/1. Samuel
zurückfällt. Gepunktete Kalenderdaten wie
`am 03.05.2026` dürfen dabei nicht als Amos-Stelle erkannt werden. Dokumente ergänzen
`rewriteBibleReferenceLinks()`: Ist der vollständige Text eines vorhandenen Links eine Bibelstelle,
wird dessen Ziel aus diesem Text abgeleitet, einschließlich des ganzen Versbereichs. Neue Importe
speichern diese Ziele im bereinigten Markdown; bestehende Dokumente werden beim Anzeigen und im Editor
sofort entsprechend dargestellt und beim nächsten visuellen Speichern normalisiert, ohne Neuimport
oder schreibenden GET. Andere Links behalten ihre Ziele. Im Tiptap-Editor sind
dieselben Treffer nicht persistierte ProseMirror-Dekorationen; sie dürfen `body_markdown` und damit einen
Markdown-Roundtrip nicht verändern. Im Editor positioniert ein Linkklick die Schreibmarke;
Strg-/Cmd-Klick öffnet kein Ziel mehr. Die Bibelvorschau bietet „Bibelstelle öffnen“, der am Text
verankerte Linkeditor „Link öffnen“. Die Toolbar unterstützt Links und H1–H6.
Verslisten mit `+` oder `.` erben Buch und Kapitel und erzeugen einzelne Links und Suchintervalle:
`Joh 7,12+47` beziehungsweise `Joh 7,12.47` umfasst ausschließlich Verse 12 und 47. Die Endungen
`a`, `b`, `c` referenzieren den ganzen Vers, auch an Bereichsgrenzen. `f` erweitert um einen,
`ff` um zwei Verse (`Joh 7,12f` → 12–13, `Joh 7,12ff` → 12–14); `ff` ist bewusst ein festes Minimum
ohne automatisch erratenes Abschnittsende. Wie explizite Versbereiche bleiben diese Nummern im
genannten Kapitel; werkabhängige Verszählungen werden im reinen Parser nicht erraten. Die originale
Schreibweise bleibt im Text erhalten. Editor, Vorschau und abgeleitete Dokumentindizes nutzen dieselbe
Erkennung; Parser-Version 3 lässt vorhandene Arbeitskopien beim Startup erneut indizieren.
Unterstreichen und Hervorheben verwenden ausschließlich attributfreie `<u>`-/`<mark>`-Tags als
Markdown-Erweiterung; alle sonstigen Roh-HTML-Regeln bleiben erhalten. Explizite Verse und kapitelübergreifende Bereiche zeigen über
`verseHoverPopover` bei Maus-Hover und Tastaturfokus echten Bibeltext; dafür werden die bestehenden
internen Reader-Resource-/Kapitel-Endpunkte und ihr kapitelweiser Client-Cache wiederverwendet. Im eigenständigen
Dokumenteditor und auf öffentlichen Notizseiten stammt der Text ohne persönliche Standardübersetzung
aus der ersten sortierten öffentlichen, fertigen Bibel. Ohne persönliche Standardübersetzung verwendet der Reader-Sidecar die erste gerade sichtbare Bibelressource, damit
die Vorschau mit dem unmittelbar daneben gelesenen Text übereinstimmt. Escape schließt die zugängliche
Vorschau. Mehrkapitelabrufe sind auf 50 Kapitel begrenzt; reine Kapitelangaben bleiben navigierbare
Links ohne Textvorschau; im Editor erhalten sie nur das explizite Öffnen-Angebot.
Im visuellen Dokumenteditor besitzt die Versvorschau zusätzlich „Bibeltext einfügen“;
`/bibel <Stelle>` plus Enter ist der Tastaturweg. Beide fügen ein gewöhnliches Blockzitat mit fetter
Quellenzeile ein, kein proprietäres ProseMirror-Element.
„Bibelstelle öffnen“ verwendet im Sidecar die erste aktive Bibelkachel in Workspace-Reihenfolge;
deren Tabgruppe bleibt erhalten und synchronisiert sich wie bei jeder Stellennavigation. Ohne aktive
Bibel wird die persönliche Standardbibel beziehungsweise die erste öffentliche, fertige Bibel als
neuer Tab mit Gruppe A geöffnet, bevorzugt in einer leeren, sonst in der ersten Kachel. Layout und
vorhandene Tabs bleiben erhalten. `openBibleReference` nutzt dieselben geschützten Reader-Mutationen
wie andere Tab-Aktionen; anschließend navigiert SvelteKit im selben Browser-Tab und erhält den
Sidecar-Editor sowie unveränderte Kapitelstreams. Der eigenständige Editor übergibt Dokument und
optionale Zielstelle über einen pro Root-Layout erzeugten Kontext an den Reader. Sowohl die Vorschau
als auch „Im Arbeitsbereich öffnen“ und der Rückkehrlink zum Bibeltext warten zuvor auf Autosave.
Stellenlinks und der dynamisch erzeugte „Bibelstelle öffnen“-Link im Vorschau-Popup setzen
`data-sveltekit-preload-data="off"`. Sonst kann ein Hover-/Touch-Prefetch den persönlichen Reader-Stand
bereits ändern und damit die noch ausstehende geschützte Öffnungsaktion in einen Versionskonflikt treiben.

Ein einziges `ReferenceContextMenu` im Root-Layout behandelt Rechtsklicks auf Bibelverse,
Suchtreffer und Stellenlinks einschließlich Dokumenteditor und Lexika. Explizite `data-reference`-
beziehungsweise `data-verse-key`-Attribute und interne Reader-Links liefern das Ziel;
`data-bible-id` beziehungsweise `data-resource-id` bestimmen die öffentliche Quellübersetzung für
„Vers kopieren“. Eingabefelder und fremde Links behalten ihr Browsermenü. A–E öffnen über
`openBibleReference` zuerst eine aktive, ersatzweise die erste inaktive Bibel der gewählten Gruppe.
Fehlt sie, wird eine Bibel ergänzt, bevorzugt in einer leeren oder zur Gruppe gehörenden Kachel.
Andere Gruppen und vorhandene Tabs bleiben erhalten. Reader und Dokumenteditor registrieren ihren
Öffner in einem pro Root-Layout erzeugten Kontext; andere Seiten übergeben das Ziel beim Wechsel zum
Reader. Die letzte Reader-Adresse bleibt dafür kontogebunden im flüchtigen Root-Kontext.
Ausstehende Dokumentänderungen werden vor dem Wechsel gespeichert. `Menu.openAt()` unterstützt
für Rechtsklicks eine Mausposition und verschiebt das Menü bei Bedarf vorübergehend in den modalen
Zen-Dialog; beim Schließen wird es zurückgesetzt. Tastaturnavigation überspringt deaktivierte Einträge.

Der Dokumenteditor begrenzt seine Höhe auch eigenständig auf den Viewport; nur der Schreibbereich
scrollt, Werkzeugleiste und Footer bleiben erreichbar. Visuelle Änderungen bleiben bis zum entprellten Speichern, expliziten Flush oder Wechsel zu Markdown
im ProseMirror-Dokument maßgeblich. Der Dirty-Status umfasst auch noch nicht serialisierten Text;
Navigation, Metadatenänderungen und während einer Antwort weitergetippter Text dürfen ihn nicht
überspringen. Arbeitsstand-/Formatänderungen verwenden wie Anlagen `withRevision()` und reservieren
damit dieselbe serielle Queue wie Autosave. Bibelstellen-Dekorationen werden durch Transaktionen
verschoben und nur in den tatsächlich geänderten Textblöcken neu erkannt; Code und explizite Links
behalten ihre bisherigen Regeln. Die Zähler im Footer zählen den sichtbaren
Dokumenttext ohne Titel und Markdown-Syntax: Wörter als Läufe ohne Leerraum, Zeichen als Unicode-Codepoints
inklusive innerem Leerraum. Die Inhaltsübersicht wird aus H1–H6 im Editor abgeleitet, ohne IDs oder
andere Metadaten in Markdown zu schreiben. Am rechten Rand zeigt sie im Ruhezustand nur schmale Striche
für die Überschriften; Hover über diese Leiste beziehungsweise Tastaturfokus oder Antippen öffnet die
vollständige Gliederung als überlagernde Karte. Dieselbe Karte enthält die aus- und eingehenden
Dokumentverknüpfungen. Eine Textauswahl öffnet die Formatierung am Text; Linkbearbeitung verwendet
dasselbe am Viewport begrenzte Popup.
„Zen-Modus“ beziehungsweise Strg-/Cmd+Shift+F im Editor maximiert auch den Sidecar-Editor.
Dabei wird dieselbe Editor-DOM-Instanz in einen modalen Dialog verschoben und danach zurückgesetzt:
Undo-Historie, Auswahl und Autosave bleiben erhalten. Escape verlässt den Modus. Die Bibelvorschau
muss innerhalb dieses Dialogs liegen, damit sie in der modalen Browser-Ebene bedienbar bleibt.

Ein `/` an einer Wortgrenze öffnet im visuellen Editor ein an der Schreibmarke platziertes Befehlsmenü
für Absatz, H1–H3, Listen, Zitat, Codeblock, Trennlinie, Tabelle und Bibeltext; `/bibel <Stelle>` plus Enter bleibt
der direkte Tastaturweg. `@` öffnet dort die Suche nach ausschließlich eigenen, nicht gelöschten Notizen
und Ausarbeitungen anhand von Titel, Fließtext oder Schlagwort. Eine Auswahl fügt einen gewöhnlichen
Markdown-Link der Form `[Titel](/notes/<uuid>)` ein. `document_links` ist nur der daraus abgeleitete,
gerichtete Suchindex für Rückverknüpfungen: `syncDocumentLinks()` ersetzt ihn innerhalb derselben
revisionierten Speichertransaktion. Beide Fremdschlüssel enthalten `user_id`, unbekannte oder fremde IDs
werden verworfen, Selbstverknüpfungen sind verboten. Gelöschte Ziele bleiben als nicht aufrufbare
Verknüpfung indexiert, eingehende Links gelöschter Quelldokumente werden ausgeblendet. Beim Reader-Sidecar
öffnet die Seitenleiste ein verknüpftes Dokument erst nach erfolgreichem `flush()` im selben Sidecar;
private Dokument-IDs gelangen dabei weiterhin nicht in Reader-URL oder lokalen Speicher.
Die eigenständige `/notes/[id]`-Seite schlüsselt `DocumentEditor` nach Dokument-ID und setzt ihre lokale
Arbeitskopie auch dann zurück, wenn zwei nacheinander geladene Dokumente dieselbe Revision besitzen.

Der kompakte Reader-Editor ist kein neunter Workspace-Tab: Der Schalter „Notizbereich“ im
`ReaderLayoutPicker` blendet ihn am Desktop als eigene rechte Sidecar-Spalte neben der unveränderten
Kachelanordnung ein. Mobil sind „Lesen“ und „Notiz“ zwei tastaturbedienbare Ansichten, damit der
Bibeltext nicht zusammengedrückt wird. Ohne geöffnetes Dokument folgt die Sidecar-Erstellung der
sichtbaren Stelle des fokussierten Bibel-Tabs; daneben stehen owner-geprüfte Suche sowie Typ-, Tag- und
Stellenfilter zur Verfügung. Am Desktop ist die Sidecar-Breite über einen horizontal bewegten Trenner
änderbar. Der Sidecar-Filter „Nur Notizen zum aktuellen Kapitel“ findet eigene Notizen und Ausarbeitungen
über das gesamte sichtbare Kapitel, unabhängig vom Übersetzungsbezug. Sein stabiler Lade-Schlüssel
besteht aus Kapitel und Tabgruppe sowie den Such-/Tagfiltern: Scrollen innerhalb desselben Kapitels
löst keinen erneuten Bibliotheksabruf aus. `/api/documents` akzeptiert dafür auch reine Kapitelangaben
und prüft sie als vollständiges kanonisches Versintervall. Die Erstellung einer Notiz behält den konkreten sichtbaren
Vers und die gewählte Übersetzung als Kontext. Suchbegriff, Schlagwort und Stellenfilter des Sidecars stehen als `notesQuery`, `notesTag` und
`notesFilter=current` in der Reader-URL und werden bei jeder Reader-Aktion mitgeführt. Flache
URL-Änderungen halten diese Filter zusätzlich in `page.state.readerNotesFilters`, weil SvelteKits
`replaceState` die geladene `page.url` nicht aktualisiert. Diese Filter gehören nicht zum gespeicherten
Konto-Workspace und enthalten keine private Dokument-ID. Der Schalter speichert ausschließlich Sichtbarkeit und harmlose Breite
(`reader-notes-sidecar-open`, `reader-notes-sidecar-width`); eine private Dokument-ID gelangt weder in Reader-URL/History noch in
`localStorage`. Beim Öffnen wird der aktuelle Vers der zuletzt aktiven Bibelspalte als Kontext verwendet;
Die zuletzt geöffnete Dokument-ID wird getrennt davon im `sessionStorage` des Browser-Tabs unter
`reader-notes-sidecar-document` zusammen mit der Nutzer-ID gemerkt. Reload und der Wechsel zwischen
vollständigem Editor und Workspace stellen dieselbe Notiz/Ausarbeitung wieder her. Jeder Abruf prüft
den Eigentümer erneut; fremde Nutzer-IDs werden ignoriert, 401/404 entfernen den gespeicherten Eintrag.
Der Wechsel zur Notizübersicht löscht die Auswahl; bloßes Ausblenden erhält sie. Dokumentinhalte und
offene Dokument-IDs gehören weiterhin weder in Reader-URLs noch in geräteübergreifende Workspaces
oder `localStorage`. Bei gesperrtem Sitzungsspeicher bleibt der Kontext-Übergang im laufenden Tab möglich.
Die Sidecar-Bibliothek öffnet Dokumente im `compact`-Modus von `DocumentEditor.svelte`. Laden und Autosave verwenden unverändert das eigentümergeprüfte interne
`GET`/`PATCH /api/documents/[id]`. Wechsel, Ausblenden und Schließen warten auf `flush()`; ein
Speicherfehler oder Revisionskonflikt lässt den Editor sichtbar. Notizen erzeugen keine Icons oder
Unterstreichungen im Bibeltext. Der Notizbereich öffnet die Bibliothek und legt Notizen zur sichtbaren
Stelle an. „In Notiz einfügen“ im Versmenü verlangt einen geöffneten, bearbeitbaren Sidecar-Editor.

Dokumenttabellen verwenden echte rechteckige GFM-Tabellen: genau eine Kopfzeile, beliebig viele
Datenzeilen, leere Zellen und Ausrichtung je Spalte. Die sichere HTML-Ableitung erlaubt `table`,
`thead`, `tbody`, `tr`, `th` und `td`; nur `align="left|center|right"` bleibt als Tabellenattribut.
Attributfreies `<br>` trägt harte Zellumbrüche portabel durch Markdown, Editor, Word und PDF.
Code mit einem echten Backslash direkt vor einem Pipe-Zeichen verwendet in GFM-Zellen eine eng
begrenzte attributfreie `<code>`-Kodierung mit numerischen Zeichenreferenzen. Der gemeinsame Lexer
wandelt ausschließlich dieses Textpaar in einen normalen Code-Token um; HTML, Word und PDF rendern
denselben literalen Inhalt. Dies ist keine allgemeine Raw-HTML-Freigabe.
Zusammengeführte Zellen, Pixelbreiten und verschachtelte Tabellen gehören nicht zum Markdownvertrag.
Der Editor verwendet vorhandene ProseMirror-Tabellenfunktionen: eine Inline-Absatzstruktur je Zelle,
Enter als harter Umbruch, Tab/Shift+Tab als Zellnavigation. Zeilenaktionen erhalten genau die erste
Zeile als Kopfzeile; Ausrichtung betrifft die ganze Spalte. Neue Tabellen, Zellenänderungen und
Strukturaktionen gehören zur normalen Undo-/Autosave-Transaktion. Breite Tabellen scrollen innerhalb
ihres eigenen Bereichs, ohne die gesamte mobile Seite zu verbreitern. Nur die Leseansicht ergänzt
`tabindex="0"` für Tastatur-Scrolling; dieser Laufzeitwert wird niemals gespeichert. Tabellengrenzen trennen auch
Suchtext und Bibelstellen-Erkennung, damit keine Referenz aus benachbarten Zellen zusammengesetzt wird.

`backfillDocumentTables` läuft beim Start nach dem Fußnoten-Backfill, nach Restore und über
`pnpm db:backfill-tables`. Wiederherstellbar sind ausschließlich echte Tabellen-Tokens im jeweils
eigenen aktuellen Markdown von Entwurf oder Veröffentlichung; die Quelle bleibt bytegenau erhalten.
Unter Dokument-/Snapshot-Zeilensperren werden erneut gelesen und HTML, Suchtext, Links und Bibelindex
atomar erneuert. Nur geänderte Ableitungen erhöhen die Dokumentrevision; historische Zeitstempel
bleiben erhalten. Nur ein zuvor aktueller öffentlicher Snapshot folgt dieser technischen Revision.
Ein veralteter Snapshot bleibt veraltet und erhält niemals Inhalte des privaten Entwurfs. Flache
„ · “-Prosa und HTML ohne passende Markdownquelle werden nicht erraten oder zurückverwandelt.
Betriebslogs enthalten ausschließlich Zähler und gegebenenfalls SQLSTATE, keine privaten Texte.

Dokumentfußnoten verwenden portable `[^id]`-Verweise und Definitionen am Markdown-Ende. Der reine
Parser in `src/lib/notes/document-footnotes.ts` liefert einen pro Aufruf isolierten Marked-Lexer;
keine globale Extension darf Identitäten oder Nummern zwischen Dokumenten teilen. IDs bleiben stabil,
Nummern folgen dem ersten Textverweis, wiederholte Verweise teilen dieselbe Definition. Code, bewusst
escapte Marker und normale Links werden nicht als Fußnoten interpretiert. Fehlende, doppelte,
verschachtelte oder nicht unterstützte Definitionen bleiben verlustfrei erhalten; verwaiste Inhalte
werden nicht automatisch gelöscht. Die gesonderte Legacy-Reparatur erkennt eindeutig gepaarte rohe
oder früher escapte Marker, zusammengezogene Definitionen und alte Mammoth-Verweise.

Das gespeicherte HTML erlaubt ausschließlich `sup[data-footnote-ref]`, `ol[data-footnotes="true"]`
und `li[data-footnote-id]` als neue Fußnotensemantik. Keine beliebigen `data-*`-Attribute oder DOM-IDs.
Drei Tiptap-Nodes erhalten diese Struktur; Verweis und neue Definition entstehen in einer einzigen
Undo-Transaktion. Bloßes Entfernen eines Textverweises verwirft keinen Fußnoteninhalt. Nur die ausdrückliche
Entfernen-Aktion darf die letzte zugehörige Definition löschen. Leseansichten ergänzen Sprungziele und
Rücklinks ausschließlich pro Renderinstanz; sie gelangen nie in Markdown, Autosave oder öffentliche
Snapshots. Bibelstellen in Fußnoten nutzen dieselben sicheren Vorschauen und Kontextaktionen.
Fußnotensprünge richten die Cursorzeile nach dem Svelte-Layoutwechsel der Kontextleiste erneut im
Editor-Scrollcontainer aus, sofern Dokument und Auswahl noch unverändert sind. Ein verspäteter Sprung
darf keine inzwischen gewählte andere Textstelle übernehmen.
Beim Verschieben derselben Editorinstanz in den Zen-Dialog werden ihre berechneten Reader-Schriftvariablen
auf den Dialog übernommen. Er liegt außerhalb von `.reading-preferences`; ohne diese Kopie würde die
persönliche Textvergrößerung verloren gehen. Die Skalierung wird dabei nicht nochmals multipliziert.

Word-Import ordnet Mammoths Fußnoten/Endnoten vor der allgemeinen Bereinigung zu. Word-Export erzeugt
native Fußnoten und erhält unreferenzierte Definitionen als sichtbaren Anhang. PDF verwendet native
Typst-Seitenfußnoten am ersten Verweis; weitere Verweise derselben Definition verlinken auf diese Nummer.
Lange Fußnoten dürfen über Seiten fortgesetzt werden. Unreferenzierte Definitionen bleiben im Anhang.
Tabellenköpfe mit Fußnoten werden nicht wiederholt, damit ihre Definitionen und Sprungziele eindeutig bleiben. Der idempotente `backfillDocumentFootnotes` läuft beim Start, nach Restore und
über `pnpm db:backfill-footnotes`: unter Dokumentzeilensperre erneut lesen, alle Textableitungen und
Referenzindizes atomar aktualisieren, Revision erhöhen, Zeitstempel erhalten. Notizen, Ausarbeitungen
und Papierkorb sind eingeschlossen. Veröffentlichungen werden ausschließlich aus ihrem eigenen
Markdown repariert; ein neuer privater Entwurf darf nie in den Snapshot gelangen. Nur eine zuvor
aktuelle Veröffentlichung folgt der technischen Revisionsanhebung. Mehrdeutige HTML-Quellen ohne
passendes Markdown bleiben unverändert. Betriebslogs enthalten nur Zähler, keine privaten Inhalte.

Dokumentbilder werden als validierte PNG-/JPEG-Data-URIs im kanonischen Markdown gespeichert und
teilen dadurch Eigentum, Papierkorb, Sicherung und Veröffentlichungs-Snapshot des Dokuments. Der
gemeinsame Parser `src/lib/notes/document-images.ts` begrenzt jedes Bild auf 512 KiB und 4096 Pixel
je Seite; das gesamte Markdown bleibt auf 1 MiB begrenzt. Aufgelöste Bildvorkommen (auch wiederholte
Markdown-Referenzen und Fußnoten) teilen 1 MiB Bildquelltext und 24 Megapixel als Gesamtgrenze,
bevor HTML oder Export-Bildmodelle aufgebaut werden. Der Browser bereitet ausgewählte Dateien
und eingefügte Zwischenablagebilder proportional auf höchstens 1920 Pixel vor. Nur validierte
Rasterdaten dürfen als `img` in Editor/Leseansichten und als eingebettete Bilddaten in Word/PDF
gelangen; externe URLs, SVG, HTML-Attribute und Dateipfade sind keine Bildquellen. Markdown-Import
und -Export erhalten diese selbst enthaltenen Bilder. Word-Bildimport bleibt ausgeschlossen.
Bildausrichtung und maximale Breite liegen im optionalen Markdown-Bildtitel `akribos:image:<align>:<width>`.
`document-images.ts` validiert beide Werte für Editor, Leseansicht und Exporte. Bilder ohne Layout
bleiben inline. Positionierte Bilder stehen in einer eigenen Zeile mit proportionaler Größe.

Der Dokumentimport unter `/notes/import` akzeptiert Word-`.docx`- und UTF-8-`.md`-Dateien oder genau
ein ZIP mit Markdown. Word wird mit Mammoth im Speicher in bereinigtes Markdown umgewandelt;
alle ZIP-Bestandteile werden vorab auf Pfade und insgesamt 16 MiB entpackte Größe geprüft, XML
verbietet DTDs und mehr als 100 Verschachtelungen. Externe Dateien und eingebettete Style-Maps sind
deaktiviert. Bestätigen prüft das Base64-kodierte DOCX erneut; `source = word` und der Originaldateiname
bleiben als Herkunft erhalten. Bilder, Anlagen, Kommentare und Seitenlayout werden mit Hinweis
ausgelassen; alte `.doc`-Dateien müssen zuvor als `.docx` gespeichert werden. Pro Markdown-Datei gelten 1 MiB Markdown plus 64 KiB YAML; pro Stapel höchstens 100 Dateien
und je 16 MiB Upload sowie relevante entpackte Daten. Die Vorschau meldet Inhaltsfehler gesammelt mit
Dateiname beziehungsweise ZIP-Eintragspfad; eine zu große lose Dateiauswahl nennt Anzahl und Grenze
als Stapelfehler. Das ZIP-Zentralverzeichnis wird vor dem Entpacken
auf Traversal/absolute Pfade, Backslashes, Symlinks, Verschlüsselung, ZIP64-Größen und unbekannte
Kompression geprüft; nichts wird auf das Server-Dateisystem geschrieben. ZIP und lose Dateien dürfen
nicht gemischt werden. Vorschau ist schreibfrei; Bestätigen parst und validiert alle Originaltexte erneut,
statt versteckten Preview-Feldern zu vertrauen, und erzeugt immer ein privates Dokument. YAML-Aliase
sind vollständig deaktiviert, damit auch innerhalb der Größenlimits keine Alias-Expansion stattfinden
kann. Rohes HTML,
unsichere Links/YAML-Felder, Embeds, externe Bilder und Anhänge werden abgewiesen oder mit sichtbarer Warnung
entfernt. Pro Dokument gelten höchstens 100 Stellenanker und 50 ausgewählte Tags; Komma und Backslash
sind in Tagsegmenten nicht zulässig. Tags werden nie implizit als Bibelstellen interpretiert. Exporte
stehen owner-only als Markdown/YAML, Word `.docx` und PDF bereit, enthalten aber keine E-Mail,
Eigentümer-ID oder Veröffentlichungsberechtigung. Import/Export von Anlagen und automatisches
Zusammenführen sind nicht implementiert. Der PDF-Export löst relative Linkziele gegen den Request-Ursprung auf, bewahrt Links als
klickbare grüne Annotationen und färbt auch freie, vom gemeinsamen Parser erkannte Bibelstellen grün;
Inline-Code bleibt davon ausgenommen. Alle PDF-Vorlagen verwenden A4, Akribos Text, Noto Sans Hebrew
und Seitenzahlen. Die Vorlagenliste in `pdf-templates.ts` muss mit `users_pdf_template_check` übereinstimmen.
`studienausgabe` ist der Standard für bestehende und neue Konten. Der eigentümergeprüfte PDF-Endpunkt
verwendet `locals.pdfTemplate` und übernimmt einen ausgefüllten Profil-Anzeigenamen des Eigentümers
in die Fußzeile und PDF-Metadaten.
`pdf-model.ts` bildet Markdown in typisierte JSON-Daten ab; ausschließlich `pdf-template.typ` ist
ausführbarer Typst-Code. Nutzereingaben dürfen niemals in Quelltext, Pfade oder Imports interpoliert
werden. Der gepinnte Typst-0.15.1-Prozess arbeitet ohne Shell, Systemfonts oder geerbte App-Secrets in
einem privaten temporären Verzeichnis. Eingabe, Ausgabe, Laufzeit und Warteschlange sind begrenzt;
Abbruch/Fehler räumen Verzeichnis und Slot auf. Compilerdiagnosen dürfen privaten Text enthalten und
werden nie protokolliert oder zurückgegeben. Details und Regressionen stehen in `docs/pdf-export.md`. Die Bereichsnavigation besteht aus „Notizen“, „Ausarbeitungen“ und „Stellensammlungen“; Import und
veröffentlichte Notizen sind kontextuelle Aktionen, Vorlagen gehören in den Ausarbeitungsbereich. Ausarbeitungen
bleiben normale Dokumente (`kind = sermon`); `/sermons` zeigt sie in kontoeigenen Spalten.
`users.sermon_columns` speichert eine geordnete JSON-Liste aus stabiler ID und frei wählbarem Namen;
`sermon_board_revision` verhindert das Überschreiben gleichzeitiger Konfigurationsänderungen.
Migration `0032_needy_spot.sql` liefert bestehenden und neuen Konten die bisherigen fünf Spalten
`idea`, `research`, `outline`, `ready`, `delivered` als Default. Neue Spalten erhalten UUIDs;
`documents.sermon_status` referenziert immer eine Spalte des Eigentümers. Board-GETs schreiben nie.
Spaltenänderungen, Dokumenterstellung, Statuswechsel und Typwechsel sperren zuerst dieselbe Nutzerzeile,
erst danach Dokumentzeilen. Löschen verlangt eine andere eigene Zielspalte, verschiebt im selben
Transaktionsblock auch ruhende Notizmetadaten und Papierkorb-Dokumente und erhöht deren Revisionen.
Mindestens eine Spalte bleibt erhalten; neue Ausarbeitungen starten in der ersten Spalte. Namen sind
auf 80 Zeichen und die Konfiguration auf 30 Spalten begrenzt; doppelte Namen werden ignorierend auf
Groß-/Kleinschreibung abgewiesen. Editor und URL-Statusfilter verwenden dieselben eigenen Spalten.
Markdown exportiert neben `sermon.status` auch `sermon.statusName`; Import verwendet eine vorhandene
eigene ID beziehungsweise denselben Namen oder legt atomar eine eigene Spalte an.
Karten sind auf ihrer gesamten Fläche über `svelte-dnd-action` ziehbar; ein normaler Titelklick öffnet
weiterhin das Dokument. Die Spalten verwenden eine äußere `dndzone` mit eigenem Typ. Karten-Events
stoppen die Weitergabe, damit sie nie die Spaltenreihenfolge überschreiben. Sortieren überträgt eine
vollständige ID-Permutation samt Boardrevision; der Server weist fehlende, doppelte und fremde IDs ab.
Ein Plus-Button nach der letzten Spalte (außerhalb der `dndzone`) legt Spalten an. Ein Titelklick öffnet
die Inline-Bearbeitung (Enter/Blur speichert, Escape verwirft); der Spaltenkopf lässt sich ziehen.
Das Drei-Punkte-Menü bietet Löschen mit Zielspalten-Dialog und Links-/Rechts-Aktionen als Tastaturalternative.
Leertaste/Tab und `Alt` + Pfeil links/rechts am Dokumentlink bleiben erhalten. Eine separate
Spalten-Verwaltungsansicht existiert nicht.
Die Bibliotheksauswahl ist in `docs/sermon-board.md` begründet. Ein redundantes Status-Select wird auf
der Karte nicht gerendert. Auch nach Drag-and-drop bleiben Karten nach geplantem Termin absteigend
sortiert; Ausarbeitungen ohne Termin folgen zuletzt. URL-Filter für Arbeitsstand, Volltext, Reihe und
Jahr sind kombinierbar. `sermon_templates`
enthält frei editierbare private
Markdown-Vorlagen. `sermon_deliveries` speichert mehrere tatsächliche Durchführungen aus Kalenderdatum
und Ort über einen zusammengesetzten Dokument-/Owner-FK; jede Mutation erhöht die Dokumentrevision.
Migration `0025_clever_agent_brand.sql` legt beide Tabellen zusammen mit dem übrigen Dokumentmodell
und dem nötigen eindeutigen Dokument-/Owner-Index an.
Migration `0027_thankful_vin_gonzales.sql` ergänzt `document_links` und baut den abgeleiteten Index für
bestehende echte HTML-Links owner-sicher auf; Codebeispiele und bloßer URL-Text werden nicht erfasst.

Ausarbeitungen verwalten private Anlagen über `document_attachments` und
`/api/documents/[id]/attachments[/attachmentId]`. Die Binärdaten liegen als PostgreSQL-`bytea` in
derselben Datenbank und sind dadurch Teil bestehender Backups/Wiederherstellungen; Metadatenabfragen
laden niemals den Dateiinhalt. Pro Datei gelten 50 MiB, pro Dokument insgesamt 200 MiB und 50 Dateien.
Uploads werden vor `formData()` begrenzt gestreamt; die gemeinsame Dokumentzeilensperre schützt
Eigentümer, aktiven Ausarbeitungstyp, Revision und Quotenprüfung atomar. Der zusammengesetzte
Owner-Fremdschlüssel und Download-Join verhindern fremden Zugriff auch für Administratoren.
Downloads erzwingen `attachment`, `nosniff`, CSP-Sandbox und `private, no-store`.
Papierkorb und Wechsel zu Notizen lassen Anlagen ruhen; Wiederherstellung beziehungsweise Rückwechsel
machen sie erneut zugänglich. Physisches Dokument-/Kontolöschen löscht die Dateien per Cascade.
Anlagen sind weder Bestandteil öffentlicher Notizen noch der Markdown-/Word-/PDF-Exporte.
Die interne Dokumentbibliotheks-API filtert anhand derselben kompakten Stellenprojektion wie die
Notizbibliothek. Sie verwendet dieselbe Titelrelevanz vor ihrer eigenen Sortierung nach
Änderungsdatum, auch für die ersten acht Vorschläge des @-Menüs. Erst nach allen Filtern lädt sie
höchstens 100 Vorschauen; vollständige Körper werden bei aktueller Parser-Version nicht erneut gelesen
oder geparst. Fehlende/veraltete Projektionen bleiben während rollender Deployments im Speicher
rekonstruierbar, ohne GET-Schreibzugriffe. Das Ausarbeitungsboard liest nur Workflow-Metadaten und
höchstens 136 Vorschauzeichen pro Dokument; Suchen prüfen weiterhin den vollständigen Suchtext.
Word und PDF exportieren die Markdown-Blockstruktur über den Parser. Codeblöcke und Inline-Code sind
wörtlicher Inhalt, normale Formatierungen verändern keine unformatierten Sternchen, Unterstriche oder
URLs. Word-Links auf interne Dokumente verwenden die aktuelle Server-Origin. Doppelte Vorlagennamen
bleiben durch den eindeutigen Datenbankindex geschützt und liefern auch bei eingepackten Drizzle-
Fehlern einen erklärten HTTP-409-Konflikt; die Formularverbesserung erhält den eingegebenen Entwurf.

`DocumentEditor.withRevision()` hält für Upload/Löschen dieselbe serielle Queue wie Autosave:
ausstehender Text wird vorher gespeichert, während des Uploads eingegebener Text danach mit der neuen
Revision. Weitere Uploads, Metadatenformulare und Navigations-Flushes warten auf diese Queue.

### Zusammenarbeit an Stellensammlungen (issue #129)

Eine Stellensammlung hat genau einen Eigentümer (`verse_lists.user_id`), der sie umbenennen, löschen, den
öffentlichen Teilen-Link umschalten und Mitglieder verwalten darf. Der öffentliche Link (`slug`) bleibt
unverändert bestehen und ist unabhängig von der neuen, E-Mail-basierten Mitgliedschaft: eine Liste kann
beides, nur eines oder keins von beidem haben. Mitgliedschaft läuft über zwei Tabellen, nach demselben
Muster wie `email_verifications`/`password_resets` — nur der Hash des Einladungstokens wird
gespeichert:

- `verse_list_invites`: eine ausstehende Einladung an eine E-Mail-Adresse, 7 Tage gültig, einmal
  verwendbar. `createVerseListInvite()` (`src/lib/server/repositories/verse-list-members.ts`) ersetzt
  eine bereits ausstehende Einladung an dieselbe Adresse durch eine neue, statt eine zweite
  nebenherlaufen zu lassen — wie das erneute Einschalten des Teilen-Links einen neuen `slug` erzeugt.
  Die Landing-Page `/invites/[token]` liest den Token nur lesend (`peekVerseListInvite`), damit
  E-Mail-Client-Prefetching ihn nicht verbraucht; erst ein expliziter Klick löst `acceptVerseListInvite()`
  aus. Diese Funktion verlangt zusätzlich, dass die normalisierte E-Mail-Adresse des angemeldeten Kontos
  mit der eingeladenen Adresse übereinstimmt — der Token allein genügt nicht, falls die Mail
  weitergeleitet wurde oder in einem geteilten Postfach landet.
- `verse_list_members`: eine akzeptierte Mitgliedschaft (Liste, Nutzer, wer eingeladen hat). Der
  Eigentümer selbst steht hier nicht drin; Besitz wird immer direkt über `verse_lists.user_id` geprüft.
  `findListAccess()` ist die einzige Stelle, die "Eigentümer oder Mitglied" gemeinsam prüft, und liefert
  `{ list, isOwner }` oder `undefined` — eine fremde oder nie eingeladene Liste ist damit ebenso
  "nicht gefunden" wie bei einer reinen Eigentümerprüfung.

Einladungsannahme verbraucht den weiterhin gültigen, unbenutzten und adressgleichen Token per
bedingtem UPDATE mit RETURNING innerhalb derselben Transaktion wie die Mitgliedschaft. Ein früherer
Lesezugriff genügt nicht: Paralleler Widerruf, Ablauf und eine zweite Annahme werden beim Verbrauch
erneut geprüft; ohne verbrauchte Zeile entsteht keine Mitgliedschaft.

**Löschregel für Vers-Einträge:** Jedes Mitglied darf Verse hinzufügen (`addVerseToList()`, mit
`addedByUserId`). Beim Entfernen (`removeVerseFromList()`) darf ein Mitglied nur einen selbst
hinzugefügten Vers löschen; der Eigentümer darf jeden Eintrag löschen. Die reine Regel steht als
`canDeleteItem()` in `verse-lists.ts` und wird sowohl serverseitig in der Form Action als auch beim
Laden der Seite (Anzeige des Lösch-Buttons) verwendet — eine einzige Quelle für beide Stellen.
Kommentare kennen dieselbe Ausnahme zugunsten des Eigentümers: `deleteComment()` erlaubt Autor _oder_
Eigentümer, nicht nur den Autor (leichte Moderation, konsistent mit der Vers-Löschregel).

**Kommentare** ersetzen das frühere einzelne `verse_list_items.note_html`-Feld durch echte Threads in
`verse_list_item_comments` (`item_id`, `parent_comment_id` nullable für Antworten, `author_user_id`,
`body_html`). Eine Antwort muss zum selben `item_id` gehören wie ihr `parent_comment_id` —
`addComment()` prüft beides gegen die übergebene `listId`, bevor irgendetwas eingefügt wird, damit
weder eine fremde Liste noch ein anderer Vers-Eintrag über erratene UUIDs adressiert werden kann. Das
Löschen eines Kommentars löscht über den selbstreferenzierenden Fremdschlüssel (`ON DELETE CASCADE`)
auch alle Antworten darunter. Migration `drizzle/0021_warm_slayback.sql` fügt die neuen
Tabellen sowie `verse_list_items.added_by_user_id` (zunächst nullable) hinzu und enthält direkt im
Anschluss an die generierte DDL zwei handgeschriebene Backfills (nach demselben Muster wie
`drizzle/0016_normalize_note_divs.sql`): jeder bestehende Eintrag bekommt als `added_by_user_id` den
Listeneigentümer, und jedes nicht-leere `note_html` wird ein Root-Kommentar (`parent_comment_id = null`),
ebenfalls vom Eigentümer verfasst. Migration `drizzle/0022_demonic_photon.sql` macht die Spalte danach
`NOT NULL` und löscht `note_html`. Wer an diesem Bereich weiterarbeitet: eine Schema-Änderung, die eine
Spalte gleichzeitig hinzufügt und eine andere entfernt, lässt `drizzle-kit generate` interaktiv nach
Umbenennen-oder-nicht fragen (nicht scriptbar) — deshalb der Zwischenschritt mit einer vorübergehend
nullable Spalte.

**Reaktionen** (`verse_list_item_comment_reactions`) sind auf die 8 GitHub-Issue-Emojis festgelegt
(👍 👎 😄 🎉 😕 ❤️ 🚀 👀, `src/lib/notes/reactions.ts` — bewusst außerhalb von `src/lib/server/`, damit
sowohl das Schema als auch die client-seitige Reaktionsleiste dieselbe Konstante importieren, ohne
Server-Code ins Client-Bundle zu ziehen). Zusammengesetzter Primärschlüssel
(`comment_id`, `user_id`, `emoji`) macht "erneut mit demselben Emoji reagieren" zu einem Toggle:
`toggleCommentReaction()` löscht die Zeile, falls sie existiert, sonst fügt sie sie ein.

**Sichtbarkeit personenbezogener Daten:** Wer wen eingeladen hat und wer welchen Vers/Kommentar verfasst
hat, wird Eigentümer und Mitgliedern gegenseitig mit Namen (Fallback: E-Mail-Adresse) angezeigt — sie
kennen sich bereits über die Einladung. Der anonyme, öffentliche `/l/{slug}`-Link bekommt dagegen nie
eine rohe E-Mail-Adresse zu sehen: `loadVerseListItems()`/`loadCommentsForList()` ersetzen einen
fehlenden Anzeigenamen dort durch einen generischen Platzhalter (`redactEmail`-Option bzw.
`currentUserId === null`). Auch `/api/v1/lists/[id]` setzt `redactEmail`, solange kein persönlicher
Besitzer-/Mitgliedszugriff vorliegt: Gäste, fremde Konten und öffentliche API-Schlüssel (auch des
Besitzers) erhalten niemals die E-Mail als Ersatz für einen Anzeigenamen. Ausstehende Einladungen
(mit E-Mail-Adresse) werden im `load()` von
`/lists/[id]` nur an den Eigentümer ausgeliefert, nicht an andere Mitglieder — SvelteKit schickt die
komplette `load()`-Rückgabe zum Browser, unabhängig davon, was die Vorlage tatsächlich rendert.

Die Vers-Menü-Schnellwahl im Reader (`VerseMenu.svelte`, `markedVersesByList()`, `addToList`/
`removeFromList` in `[...reference]/+page.server.ts`) funktioniert bewusst sowohl für eigene als auch
für geteilte Listen (`findListAccess()` statt reiner Eigentümerprüfung); ein Vers dort abzuhaken legt
ihn mit `addedByUserId` des angemeldeten Kontos an.

Der Fremdschlüssel von `verse_comments.resource_id` ist absichtlich `ON DELETE RESTRICT`. Bibeln
werden ausschließlich über `deleteResource()` mit einer anderen Bibel als Pflichtziel entfernt; die
Kommentare werden in derselben Transaktion verschoben. Existiert am Ziel bereits ein Kommentar für
dieselbe Person und Bibelstelle, bleiben beide Texte mit einem Herkunftshinweis zusammen erhalten.

Ressourcen besitzen getrennte optionale Darstellungstitel: `coverTitle`, `tabTitle`,
`selectionTitle` und `selectionSubtitle`. Bei älteren/importierten Datensätzen fallen diese in
`listResources()` auf `abbrev` beziehungsweise `name` zurück. `sortOrder` bestimmt die Reihenfolge
innerhalb der Kategorien und damit auch in der Werkauswahl; die Administration normalisiert sie beim
Verschieben in Zehnerschritten. Im Reader-Tab wird `tabTitle` als sichtbare Bezeichnung und zugänglicher
Name verwendet; `selectionTitle` gehört ausschließlich in Werkauswahl und Werk-Informationen.
`licenseHtml`/`usageNotesHtml` belegen keinen dauerhaften Footer mehr, sondern sind über das Info-Symbol
der jeweiligen Tab-Werkzeugleiste erreichbar. Die Werkauswahl ist ein schlankes, am Auslöser
verankertes und durchsuchbares Dropdown; Werkdetails werden nach verzögertem Maus-Hover beziehungsweise
Tastaturfokus in einer separaten Infokarte gezeigt und sind auf Touch über das Info-Symbol jeder Zeile
erreichbar.

Die Ressourcenadministration ist bewusst eine Master-Detail-Ansicht: Die linke, höhenbegrenzte Liste
filtert clientseitig nach Kategorie und Suchtext, rechts wird immer nur eine Ressource bearbeitet. Die
Auswahl steht als `resource`-Queryparameter in der URL, damit sie nach Speichern oder Sortieren erhalten
bleibt. Speicher-, Sortier- und Statistikformulare führen diese Auswahl ausdrücklich in ihrer
Action-Adresse mit; `?/save` allein würde sie bei einem normalen POST ersetzen. Mit JavaScript sind
die Formulare erweitert und aktualisieren die Daten ohne Dokumentneuladung, sodass Auswahl und
Listenfilter erhalten bleiben. Auf schmalen Bildschirmen scrollt die Auswahl zum einzelnen Editor statt alle Formulare
untereinander zu rendern.

Die Produkt-Tour (`ProductTour.svelte`, Schritte in `src/lib/tour/steps.ts`, Laufzustand in
`tour-state.svelte.ts`) ist eine schlanke Eigenimplementierung (Spotlight per CSS-`box-shadow`, kein
Tour-Framework) und wird von `SiteHeader` ausschließlich gemountet, solange `readerPreferences` gesetzt
ist — die erklärten Ziele (Chooser, Wortstudie, Ressourcen-Tab, Tabgruppe, `.flow-chapter-number`) gibt es
nur im Reader. Der neue Menüpunkt „Produkt-Tour" erscheint deshalb ebenfalls nur dort. Ein Schritt, dessen
Zielelement fehlt oder unsichtbar ist, wird übersprungen statt auf nichts zu zeigen. Fortschritt wird als
"erledigt" verstanden, sobald die Tour beendet oder aktiv geschlossen wurde: nicht angemeldet über das
Cookie `tour-guest-done` (wie `theme`/`reader-font-scale`, nicht `httpOnly`), angemeldet über
`users.tour_completed_at` (per `POST /api/tour`, analog zu `/api/theme`) — geräteübergreifend. Meldet sich
jemand an, der die Tour bereits als Gast beendet hat, zeigt die erste Ausführung im Reader nur noch die
zusätzlichen, angemeldeten Schritte (`MEMBER_TOUR_STEPS`); sonst die vollständige Sequenz. Da Login und
Registrierung standardmäßig auf `/account` weiterleiten, nicht in den Reader, erscheint die Tour für
diese Fälle beim nächsten Reader-Besuch automatisch, nicht zwingend unmittelbar nach dem Einloggen.
Die Gast-Tour endet mit einem Hinweis auf Markierungen, Notizen, Ausarbeitungen, Stellensammlungen
und gespeicherte Arbeitsbereiche nach der Anmeldung sowie einem Link zur Registrierung.
Dieser Schritt gehört ausschließlich zur Gast-Tour; angemeldete Leser sehen ihre Funktionsschritte.
Die globale Top Bar nutzt die gesamte Fensterbreite: Logo links, Ansichts-/Kontofunktionen rechts,
auch auf 4K-Monitoren und unabhängig von der begrenzten Inhaltsbreite einer Unterseite.

Das Benutzer-Menü (`/account`) enthält nur Profil & Sicherheit sowie Darstellung. Der aktive
Abschnitt steht im `tab`-Queryparameter und bleibt über Reload und Browser-History erhalten.
Das Profil verwendet eine gemeinsame Speicheraktion für Anzeigename und optionales Passwort.
Bei einer Passwortänderung werden beide Werte erst nach erfolgreicher Prüfung gemeinsam geschrieben.
Die erfolgreiche Profilaktion verwendet `update({ reset: false })` und leert gezielt die
Passwortfelder. Ein allgemeiner Formular-Reset leert auch unveränderte Kontofelder im Browser.
Stellensammlungen sind der dritte Reiter im Dokumentbereich und liegen unter `/lists`; dort können
eigene und geteilte Sammlungen geöffnet und neue angelegt werden. Alte `/account?tab=lists`-Links
leiten zur neuen Übersicht weiter. Konto-GETs laden weder Sammlungen noch die Legacy-Kommentarliste.
Die bestehenden `/lists/[id]`-, `/l/[slug]`- und API-Adressen sowie Zusammenarbeit bleiben erhalten.
Die drei Übersichten `/notes`, `/sermons` und `/lists` verwenden dieselbe Seitenbreite und denselben
`DocumentAreaHeader`. Titel, Beschreibung, Aktionszeile und Bereichsreiter behalten dadurch beim
Wechsel ihre Position; auch ohne Seitenaktionen bleibt deren Platz auf schmalen Bildschirmen reserviert.

## Daten, Suche und Sicherheit

API-Anfragen für das Rate-Limit werden beim Start und danach minütlich bereinigt, auch für inzwischen
inaktive Schlüssel und IPs. Der nicht blockierende Wartungslauf löscht über einen Zeitindex höchstens
5000 abgelaufene Zeilen je Transaktion und arbeitet weitere Batches ohne überlappende Läufe ab. Das
aktuelle Ein-Minuten-Fenster bleibt erhalten; Datenbankfehler werden beim nächsten Lauf erneut versucht.
Die letzte erfolgreiche API-Schlüsselnutzung wird durch eine tatsächlich ausgeführte Abfrage gespeichert.

Eine Backup-Wiederherstellung gleicht nach der Migration zuerst ihre Laufhistorie ab: Im Dump
enthaltene `queued`-/`running`-Jobs sind historische Zustände und werden als unterbrochen markiert.
Die aktuelle Sicherheitskopie und der aktuelle Restore werden aus ihrem vor `pg_restore` erfassten
Stand wieder eingesetzt; fehlt ihr Ersteller im älteren Dump, wird `created_by` NULL. Erst nach den
weiteren Reparaturen wird der aktuelle Restore abgeschlossen. So bleiben Verlauf und Freigabe für
spätere Backups auch ohne Serverneustart korrekt. Der reale Wiederherstellungstest verwendet eine
eigene temporäre Datenbank und prüft zwei aufeinanderfolgende Restores.

Die kanonischen 66 Bücher und Referenzregeln liegen in Code unter `src/lib/bible/`. `verses.segments`
enthält die Darstellung, `verses.text` die Suche. Strong-Wörter sind zusätzlich normalisiert in
`verse_words`; Statistiken und Suchbegriffe werden materialisiert und nach Imports aktualisiert.

„Übersetzt als“ gruppiert alle bereits vorgezählten `strong_glosses`-Formen erst nach erkannten
Übersetzungslemmata und begrenzt anschließend die Anzeige. Maßgeblich ist die Sprache der Quellbibel,
nicht die Lexikonsprache. `data/lemmas/<sprache>.tsv.gz` enthält lokale Kandidaten mit Wortart;
Deutsch ist gebündelt, andere Sprachen bleiben ohne Datei unverändert. Der Server hält nur die
kompakten Wörterbuchbytes samt Zeilenindex im Speicher, niemals kontobezogene Ergebnisse.
Mehrdeutige Formen benötigen genau eine unabhängig belegte Grundform derselben Strong-Gruppe.
Unbekannte Formen, Funktionswörter, Mehrwortmarkierungen und kollidierende Analysen bleiben erhalten;
Substantiv- und Verb-Lemmata behalten ihre Schreibweise. Die Gesamtzahlen und Urtext-`verse_words.lemma`
ändern sich nicht. Trefferfilter lösen Grundformen und alte Wortform-Links auf dieselben originalen
SQL-Schlüssel auf; exakte Lemma-Schreibweise hat Vorrang, sonst werden alle passenden Gruppen verwendet.
Es ist kein Reimport oder Backfill nötig. Herkunft, Lizenz, Sprachdatei-Import und Grenzen stehen in
`data/lemmas/README.md` und `docs/translation-lemmas.md`. Docker muss diese Daten im Build-Kontext und
Runtime-Image mitführen; sie gehören niemals in den Browser-Bundle.

Ein Bibelimport ersetzt Text, Wortindex, Buchstatistik und Ressourcenmetadaten in einer Transaktion.
Ohne verwertbaren Text oder bei einem späteren Parserfehler bleibt der vorherige Stand vollständig
erhalten; ein leerer Import wird nie als fertige Bibel veröffentlicht. Die Regel „erster nicht leerer
Text gewinnt“ gilt für das gesamte Werk, auch über Puffer- und Buchwechsel hinweg. Jedes Duplikat
erzeugt eine Warnung; die abschließenden Zähler stammen aus dem tatsächlich gespeicherten Inhalt.
USFM-Strukturmarker gelten unabhängig von Zeilenumbrüchen; Buchwechsel schließen zuerst den alten
Vers ab. Abschnittsüberschriften in USFM und USX gehören zum folgenden Vers.

USX-ZIP (`usx-zip`) bündelt alle enthaltenen `.usx`-Buchdateien zu genau einem atomaren
Bibelimport. Optionale DBL-`metadata.xml` liefert Werkname, Kürzel, Sprache, Copyright und
`revision`; USX-/DBL-Formatversionen sind keine Quellrevision. Ohne Metadaten gilt der originale
ZIP-Dateiname, niemals der Zeitstempel des gespeicherten Uploads oder der Titel eines Einzelbuchs.
ZIP-Einträge werden nur im Speicher gelesen: höchstens 64 MiB Archiv, 500 Einträge, 32 MiB je
entpackter Datei und 256 MiB insgesamt. Pfade, lokale Dateiköpfe, Kompression, Größen und CRC
werden geprüft; mehrere Metadatendateien werden als mehrdeutige Werkauswahl abgewiesen.
USX-3-Endmarken schließen Verse ohne Warnung. Fußnoten und Querverweise bleiben sichere
`note`-Segmente außerhalb des Suchtexts; Überschriften und Abschnittsverweise gehören zum nächsten
Vers, ebenso Fußnoten in Abschnittsüberschriften. Überschriften innerhalb eines laufenden Verses
schließen diesen nicht ab; seine Fortsetzung bleibt bis zur nächsten Versmarke erhalten.
Nummerierte Psalmüberschriften bleiben Versinhalt. Nicht abbildbare Versnummern (z.B.
Buchstabensuffixe oder nicht zusammenhängende Listen) brechen den Import ab, statt Text durch
gekürzte Nummern zu überschreiben. Ein defektes oder leeres Buch bricht den gesamten ZIP-Import ab.

`resources.source_revision` (Migration 0045) enthält ausschließlich die vom letzten erfolgreichen
Import deklarierte Quellrevision, bei Zefania `XMLBIBLE/@revision`; Name, Kürzel, Rechte und
administrative Anzeigetexte sind keine Versionsquelle. Reimporte aktualisieren die separate Revision
atomisch. Startup und Backup-Restore ergänzen alte fertige Ressourcen idempotent aus höchstens
256 KiB des archivierten, realpath-geprüften Upload-Headers; fehlende oder ungültige Quellen bleiben
`NULL`. Status, Quellpfad und Zeilenversion schützen den Backfill vor parallelem Reimport. Das
Lexikon-Quellbadge verwendet `selectionTitle` und zeigt im Tooltip diese Revision beziehungsweise
„Importversion nicht ermittelt“, niemals eine aus alten Labels geratene Version.

Mehrere Lexika können dieselbe Strong-Nummer abdecken (`lexicon_entries` hat einen zusammengesetzten
Schlüssel aus `resourceId` und `strong`); `loadStrongEntry()` zeigt davon nur das mit der niedrigsten
`resources.sortOrder`, ohne die anderen zu verschmelzen. Griechische Strong-Nummern reichen bis 6020,
nicht bis zum eigentlichen Ende des Wörterbuchs (5624): Gerhard Kautz' deutsches Lexikon
(`data/stronggreek_de_kautz.xml`, siehe `docs/importing.md`) nummeriert seinen Anhang mit
Synonymgruppen 5801-6020 durch.

Das hebräische Open-Scriptures-Lexikon speichert die deutsche Fassung getrennt in
`lexicon_entries.german_translation`; die drei bisherigen HTML-Felder bleiben das englische Original.
`data/hebrewstrong.xml` ergänzt je Eintrag einen `translation`-Block mit `xml:lang="de"` und
`method="machine"|"human"`. Unvollständige Übersetzungen werden mit Warnung verworfen. Deutsch wird
standardmäßig gezeigt, das englische Original bleibt über ein natives Details-Element zugänglich.
Die gebündelte deutsche Fassung ist fachlich noch zu prüfen; ihre automatische Herkunft wird im
aufklappbaren englischen Original eindeutig als Übersetzung des Lexikonartikels erklärt. Sie erzeugt
keinen pauschalen Hinweis auf unsichere Strong-Zuordnungen.
Die Ressourcensprache bleibt `hbo`. Startup und Backup-Wiederherstellung ergänzen vorhandene fertige
`hebrew-lexicon-xml`-Ressourcen nur bei exakt übereinstimmenden Originalfeldern; bestehende Übersetzungen
und andere Lexika bleiben erhalten. GETs schreiben nicht. Schema, Herkunft, Reproduktion und
Prüfbedarf stehen in `docs/hebrew-lexicon.md`.

TSK wird trotz SWORD-Kommentartreiber als `xrefs` eingeordnet. Seine beschrifteten Parallelstellen
bleiben verlustfrei in `commentary_entries`; Reader und Tab-Suche lesen diese Texte auch für
Parallelstellenwerke. CSV/TSV-Parallelstellen bleiben in `cross_references`. Startup und
Backup-Wiederherstellung korrigieren bestehende fertige SWORD-TSK-Ressourcen idempotent anhand von
ID, Kürzel oder Originaltitel; IDs, Text, Sichtbarkeit, Darstellung und Workspace-Verweise bleiben
erhalten. Neue Importe bestimmen die Kategorie aus den Originalmetadaten vor Admin-Überschreibungen.

SWORD-Module werden über `diatheke` **buchweise** gelesen (`-k <osisId>`). Das angefragte Buch ist
damit die maßgebliche Zuordnung, nicht der Buchname in der Ausgabe: den schreibt SWORD in der Locale,
die es gerade auflöst, standardmäßig mit römischen Zahlen (`II Thessalonians`, `Revelation of John`).
`parseDiathekeOutput()` bekommt das erwartete Buch deshalb übergeben. Wo ein Name doch aufgelöst
werden muss, gewinnt die **längste** passende Wortfolge — die einwortige Endung eines nummerierten
Buchs ist eine historische Kurzform eines anderen (`Samuel` bedeutet 1.Samuel), sodass die kürzeste
Übereinstimmung `II Samuel` unter 1.Samuel ablegen würde.

Öffentliche Seiten dürfen CDN-Caching verwenden; personalisierte Reader-Seiten sind `private,
no-store`. Form Actions und APIs müssen Authentifizierung und Besitz serverseitig prüfen. Bestehende
Parser-/Sanitizer-Grenzen nicht durch `{@html}` umgehen; die wenigen erlaubten HTML-Stellen sind für
bereits bereinigte Importformate dokumentiert.

## Teststrategie

Domänenlogik wird nahe dem Modul mit Vitest getestet (`*.spec.ts`). Browserinteraktion, Scrollen,
Navigation, Formulare und responsive Zustände gehören in Playwright. Die E2E-Fixture ist bewusst klein;
bei neuen Reader-Fällen zuerst prüfen, welche Bücher/Verse `scripts/seed.ts` tatsächlich enthält.
Regressionstests sollen das beobachtbare Verhalten prüfen (sichtbarer Anker, Menürolle, URL), nicht nur
interne Variablennamen.

Ausarbeitungen können mehrere Stellensammlungen über `document_verse_lists` verknüpfen. Der
zusammengesetzte Dokument-Fremdschlüssel erzwingt denselben Eigentümer; beim Lesen werden zusätzlich
die aktuelle Eigentümerschaft beziehungsweise akzeptierte Mitgliedschaft der Sammlung geprüft.
Verlorene Mitgliedschaft darf weder Sammlungstitel noch Stellen offenlegen. Verknüpfen, Lösen und
Anlegen mit Verknüpfung sperren die eigene aktive Ausarbeitung und verlangen die aktuelle Revision.
Die Sammlung bleibt ein lebender Bezug; ihre Stellen werden nicht als Dokumentanker kopiert.
Typwechsel zu Notizen lassen die Verknüpfungen ruhen, gelöschte Sammlungen entfernen sie per Cascade.
Die Vorbereitung zeigt alle verknüpften Sammlungen samt Stellen direkt neben dem Editor.

`users.default_bible_id` speichert die persönliche Standardübersetzung für alle Bibelvorschauen und
„Bibeltext einfügen“ (auch im Reader-Sidecar). Nur verfügbare, fertige Bibeln sind auswählbar; der
globale Server-Load validiert die gespeicherte Auswahl erneut gegen die verfügbaren Bibeln. Ohne
explizite gültige Auswahl gilt im Reader dessen erste sichtbare Bibel und außerhalb die erste
sortierte Bibel. Eine Ressourcenlöschung setzt die Präferenz per Fremdschlüssel auf NULL. Die
Einstellung ist unabhängig von den offenen Reader-Ressourcen und wird über die Session auf allen
Geräten angewendet.

## Benutzerstatistik

`/admin/users` zeigt die Anzahl eigener, nicht gelöschter Notizen aus `documents` mit `kind = note`
und `users.last_web_visit_at`. Dieser Zeitpunkt erfasst erfolgreiche, angemeldete Websiteaufrufe
und echte Browserinteraktionen. Browser und Datenbank begrenzen Aktualisierungen auf einmal
pro fünf Minuten. Der POST enthält keine Seitenadresse oder Eingabedaten. Die Datenbank speichert
pro Konto nur den neuesten Zeitpunkt und liefert ihn ausschließlich an die Benutzerverwaltung.
App-API, eingebetteter Editor, Vorladen und Gastaufrufe zählen nicht. `last_login_at` bleibt ein
eigener Anmeldezeitpunkt. Für ältere Konten bleibt die Websiteaktivität bis zur ersten Erfassung leer.

### Begrenzte Arbeit bei Kommentar- und Sammlungsabfragen

`commentary_entries.search_vector` ist eine von PostgreSQL gespeicherte generierte Spalte mit GIN-Index.
Importe und Bearbeitungen halten sie automatisch aktuell. Die Kommentarsuche nutzt diesen Index für
Treffer, Anzahl und Buchverteilung; nur wörtliche Phrasen prüfen zusätzlich den bereinigten HTML-Text.
Sammlungsübersichten und Reader-Markierungen grenzen zuerst über die Vereinigung eigener und geteilter
Sammlungs-IDs ein. Erst danach werden Einträge gezählt oder Verse gelesen; Mitgliedschaften bleiben
anfragebezogen und werden nicht gecacht.

### Begrenzter Reader-Speicher und Strong-Hover

Kapitelstreams halten ein Fenster von normalerweise fünf Kapiteln. Sind mehr kurze Kapitel gleichzeitig
sichtbar, bleiben alle sichtbaren Kapitel und je ein Nachbarkapitel erhalten. Entfernen außerhalb des
Fensters bewahrt den sichtbaren Pixelanker; vorherige Kapitel werden beim Zurückscrollen erneut geladen.
Zusätzlich zu aktiven Tabs bleiben höchstens acht inaktive Kapitelstreams nach letzter Nutzung im Cache.
Ein verdrängter Tab behält seine gespeicherte Stelle und seinen Verlauf, lädt seinen Text aber erneut.
Pro Kachel behält `ReaderTabContent` zusätzlich höchstens den zuletzt verlassenen Tab als
abgetrennten DOM-Teilbaum. Nur der aktive Inhalt steht im Dokument, damit Versanker, Kopieren
und Textsuche eindeutig bleiben. Der Server bestätigt jeden Wechsel und die verfügbaren Tabs
wie bisher. Wiederverwendung ist an Konto, Arbeitsbereich, Tab, Werk und Quellrevision gebunden.
Der passende Kapitelstream muss vor dem Rendern des neuen Tabs bereitstehen.
Die Voranstell-Kompensation erfolgt weiterhin vor dem Verkleinern des Fensters.

Strong-Hover wird durch `strongHover` am Reader delegiert. Ein DOM-Index aktualisiert nur Wörter mit der
passenden primären oder zusätzlichen Strong-Nummer, ohne alle Verse reaktiv neu zu bewerten. Maus und
schwebender Stift unterstützen Hover; Stiftkontakt und Touch löschen ihn. Ausgewählte Suchtreffer nutzen
weiter separat `activeStrong`.

### Reader-Start ohne optionale Editor- und Diagrammpakete

Der Notizbereich lädt `DocumentEditor` erst beim Öffnen eines Dokuments dynamisch, parallel zur
Dokumentanfrage. Die vorhandene Anfragegeneration verhindert weiterhin, dass eine verspätete Antwort
oder ein später geladenes Modul ein inzwischen anderes Dokument öffnet. Die reine Bibliotheksansicht
lädt keinen Editor. Lexikon- und Suchansichten laden `GlossChart` über `DeferredGlossChart` erst bei vorhandenen
Übersetzungsformen; während des Downloads reserviert ein Platzhalter die Diagrammhöhe. Typimporte
dürfen diese Pakete nicht wieder in das anfänglich geladene Reader-JavaScript ziehen.

Das Header-Logo verwendet PNG-Varianten mit 140/280/420 Pixeln Breite für einfache bis dreifache
Pixeldichte, bei expliziten intrinsischen Maßen 140 × 40. `static/logo.png` bleibt die ursprüngliche
Bildquelle; die Varianten werden daraus proportional verkleinert und behalten Transparenz und Farben.

Die werkbezogene mobile Lexikonsuche verwendet `GET /api/reader/lookup?resource=<id>&q=<Begriff>`.
Der lesende Reader-Kanal prüft verfügbare Lexika und aktuelle Kontofreigaben bei jeder Anfrage;
Antworten sind `private, no-store` und enthalten nur `resourceId`, `query`, `entry` (oder `null`).
Keine Ersatzbibel, kein Ersatzlexikon und keine Workspace-Schreiboperation. Strong-Nummer, Lemma
und Umschrift verwenden dieselbe bestehende `findLexiconEntry`-Auflösung wie der Reader.
