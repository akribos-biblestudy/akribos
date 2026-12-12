# Akribos Text 2.000

Akribos Text ist die gemeinsame Leseschrift von Website, PDF-Export und nativer App.
Sie verbindet die lateinischen Buchstaben von [Source Serif 4.005](https://github.com/adobe-fonts/source-serif/releases/tag/4.005R)
mit dem polytonischen Griechisch von [Gentium Book 7.000](https://github.com/silnrsi/font-gentium/releases/tag/v7.000).
Die sechs statischen Schnitte enthalten beide Alphabete. Für Hebräisch mit Vokal- und
Kantillationszeichen bleibt Noto Sans Hebrew eine eigene Schrift.

| Einsatz              | Dateien                                                                                                  |
| -------------------- | -------------------------------------------------------------------------------------------------------- |
| Reader und Webeditor | [WOFF2](../src/lib/assets/fonts/) und [CSS](../src/lib/typography/fonts.css) mit lokalem Hebrew-Fallback |
| PDF und Flutter      | [TTF, Lizenztexte und SHA-256-Manifest](../data/fonts/pdf/)                                              |
| Herkunft und Prüfung | [Quellen und Prüfsummen](../data/fonts/akribos-text/manifest.json) und [Schriftbau](../scripts/fonts/)   |

## Herkunft und Weitergabe

Für die Schriftdateien, ihre Änderungen, die Skripte in `scripts/fonts/` und diese
Dokumentation gilt die **SIL Open Font License 1.1**. Die Anwendung selbst bleibt unter AGPL-3.0-only.

- Source Serif 4 stammt von Adobe, gestaltet von Frank Grießhammer. [Originalhinweis](https://github.com/adobe-fonts/source-serif/blob/4.005R/LICENSE.md)
  mit dem reservierten Namen „Source“.
- Gentium Book stammt von Victor Gaultney und dem Team von SIL Global. Die reservierten Namen
  „Gentium“ und „SIL“ stehen in der OFL-Datei des verlinkten Originalarchivs.
- Die Akribos-Beiträge umfassen die Auswahl, die größenabhängige Instanzbildung, den Abgleich
  der Konturen und Metriken, die Kombination der Zeichensätze und den Anschluss zusätzlicher
  Akzentzeichen an die lateinischen Buchstaben. Die Familien- und PostScript-Namen der Ableitung
  verwenden ausschließlich „Akribos Text“ bzw. „AkribosText“ und den jeweiligen Schnitt.

[OFL.txt](../data/fonts/akribos-text/OFL.txt) enthält beide Originalvermerke, die reservierten
Namen, den Akribos-Vermerk und den vollständigen Lizenztext. Jede Akribos-Schriftdatei
enthält diesen Text in der OpenType-Namenstabelle (ID 13). Bei Weitergabe der Dateien die
Vermerke und Lizenz beibehalten. Die Schrift darf mit Software verteilt und in Dokumente
eingebettet werden. Sie darf nicht für sich allein verkauft werden. Für weitere Ableitungen
gelten ebenfalls die [OFL-Bedingungen](https://openfontlicense.org/open-font-license-official-text/).

Die ausgelieferten Kopien [OFL-Akribos-Text.txt](../data/fonts/pdf/OFL-Akribos-Text.txt) und
[OFL-Noto-Sans-Hebrew.txt](../data/fonts/pdf/OFL-Noto-Sans-Hebrew.txt) sind im Web unter
`/impressum#schriftlizenzen` und in der App unter „Mehr → Über Akribos → Open-Source-Lizenzen“ lesbar.
Die Rechte an Bibeltexten und Lexika werden getrennt verwaltet.

## Aufbau und Metriken

1. Für 400, 600 und 700 verwendet der Build die aufrechte und die kursive TrueType-Quelle
   von Adobe. Die optische Größe `opsz=18` entspricht der gewählten Leseprobe. Sie bleibt
   beim Zoomen und in den PDF-Vorlagen konstant. Die Konturänderungen der früheren
   Gentium-basierten Version 1.000 entfallen.
2. Alle griechischen Buchstaben einschließlich Greek Extended stammen aus dem jeweils gleich
   gewichteten Gentium-Book-Schnitt. So wechseln Grundbuchstaben und Formen mit Spiritus,
   Akzent oder Iota subscriptum innerhalb eines Wortes nicht die Schrift. Weitere Zeichen
   für IPA, wissenschaftliche Umschrift und kombinierende Akzente ergänzen den Adobe-Bestand.
3. Das gemeinsame Raster hat 2048 Einheiten je Geviert. Maßgeblich für den Größenabgleich
   ist die obere Kontur des lateinischen o und des griechischen Omikrons ο. Je nach Schnitt
   vergrößert der Build Gentium Book proportional um etwa 5 bis 10 Prozent. Das Manifest
   enthält den genauen Wert `gentiumScaledEm` je Schnitt. Vorbreiten, Kerning, Anker und
   zusammengesetzte Buchstaben folgen derselben Skalierung. Die Strichstärken ergeben sich
   aus den echten Gewichtsschnitten und dem proportionalen Abgleich.
4. Die schreibsystemspezifischen OpenType-Regeln für griechische und lateinische Zeichen
   bleiben getrennt. Das gemeinsame Font-Raster erhält zusätzliche Ankerverbindungen für
   Umschrift wie r̥. Die ursprünglichen Hinting-Programme für unterschiedliche Raster entfallen.
5. Die Zeilenmetriken folgen Source Serif 4. Im regulären Schnitt betragen x-Höhe, Oberlänge
   und Unterlänge 985, 2122 und 686 Einheiten. Die optionale lokale Ersatzschrift Liberation
   Serif hat eine x-Höhe von 940/2048. Daher gilt `size-adjust = 985/940`. Die CSS-Werte für
   Auf- und Abstieg entsprechen 2122/2048 und 686/2048 geteilt durch diesen Faktor.

Der Reader verwendet 18 px bei 100 % für Bibel, Kommentar, Lexikon und Dokumente mit
1,7-facher Zeilenhöhe. Für Abschnitts- und Buchüberschriften gelten die Faktoren 1,2 und 1,4.
Der Bibeltext steht im Blocksatz mit automatischer Silbentrennung. Explizite Zeilenumbrüche
der Quelle werden linksbündig dargestellt. Die App verwendet dieselben TTF-Dateien auch offline.
Typst behält mit einer festen oberen Textkante von 1260/2048 em die bisherigen Grundlinienabstände
der drei [PDF-Vorlagen](pdf-export.md).

## Reproduzierbarer Build

Voraussetzungen sind Python 3.12, die festgelegten Python-Pakete und für den TTF-Schritt
die mit `pnpm install --frozen-lockfile` installierten Projektabhängigkeiten. Die normale
Website und die App laden beim Start keine Schriften von Drittanbietern.

```sh
python3 -m venv /tmp/akribos-font-env
. /tmp/akribos-font-env/bin/activate
python3 -m pip install -r scripts/fonts/requirements.txt
python3 scripts/fonts/build.py --check
pnpm fonts:pdf:check
python3 scripts/fonts/specimen.py --output /tmp/akribos-text.html
```

Der erste Check verifiziert die SHA-256-Werte der drei Quellen vor dem Öffnen und vergleicht
alle sechs neu erstellten WOFF2-Dateien und das Manifest bytegenau. Für einen Offline-Build
akzeptiert er `--source-dir VERZEICHNIS` mit `SourceSerif4Variable-Roman.ttf`,
`SourceSerif4Variable-Italic.ttf` und `GentiumBook-7.000.zip`.
Die Prüfung umfasst Konturen, Gewicht, Kursivstatus, Namen, Lizenz, Zeichenabdeckung,
Kerning sowie die Darstellung von NFC und NFD mit HarfBuzz. Die Schriftprobe enthält
alle sechs Schnitte, gemischte Texte und eine helle und dunkle Ansicht.

Bei einer beabsichtigten Änderung zunächst die Herkunft, Rechte und Hashes prüfen.
Dann die Assets neu bauen und alle Prüfungen erneut ausführen.

```sh
python3 scripts/fonts/build.py
pnpm fonts:pdf
python3 scripts/generate-pdf-layout-examples.py
```

Der zweite Schritt entpackt WOFF2 verlustfrei als TTF und prüft sämtliche OpenType-Tabellen
sowie die eingebettete Lizenz. Der letzte Schritt benötigt Typst 0.15.1, Poppler und ImageMagick.
Für die App die sechs `akribos-text-*.ttf` und `OFL-Akribos-Text.txt` aus `data/fonts/pdf/`
unverändert nach `../akribos-app/assets/fonts/` übernehmen. Vor einer Freigabe den tatsächlichen
Paketinhalt mit dem Manifest vergleichen. Änderungen am Hebräisch-Fallback erfordern zusätzlich
dessen eigene Dateien und Lizenz.
