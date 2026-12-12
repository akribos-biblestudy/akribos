# Bedienfragen auf der Hilfeseite

Unter `/help#bedienhilfe` führt eine frei formulierte Frage zu einer redaktionellen Anleitung oder zu einer Auswahl passender Hilfelinks. Bei einer biblischen Frage zeigt die Hilfe, wie man selbst im Bibeltext recherchiert. Das Formular funktioniert auch ohne JavaScript.

Die 18 Aufgaben in `src/lib/server/help/guide-cards.ts` beziehen sich auf konkrete Abschnitte des Hilfekatalogs. Suchwörter und alternative Bezeichnungen dienen allein der Auswahl. Die Antwort übernimmt die Schritte der gewählten Aufgabe in ihrer redaktionellen Reihenfolge. Die feste Anleitung zur Bibelfrage kann einen kurzen Suchbegriff aus dem Originaltext als Beispiel anzeigen. Die Hilfelinks verwenden die Anker der vollständigen Anleitungen auf den Themenseiten.

Die Frage wird als POST an die Akribos-Installation geschickt. Der Server liest das für die Sitzung zugängliche Hilfematerial und prüft bei angemeldeten Konten unmittelbar vor der Ausgabe erneut Rolle, Kontosperre und Sitzungsgültigkeit. Ein Rollenverlust verwirft die vorher berechnete Antwort. Der Text der Frage wird im Prozess für diese Antwort verarbeitet. Es gibt keinen Frageverlauf. Die öffentliche Oberfläche führt keine Inferenz aus.

## Reproduzierbarer Vergleich

Die folgenden Tests messen 52 Bedienfragen getrennt von Grenz- und Rollenfällen. Im Stand dieses PRs waren alle 44 Direktantworten richtig. Bei allen 52 Fragen fand sich die erwartete Anleitung unter den ersten drei Links. Diese Zahlen beschreiben den versionierten synthetischen Katalog.

```sh
pnpm exec vitest run --silent=false src/lib/server/help/questions.spec.ts
```

Der separate Modellvergleich schreibt eine JSON-Datei mit den offenen, synthetischen öffentlichen Fällen. Er enthält die Fallnummer, Frage, zulässige Aufgaben samt Voraussetzungen und vollständigen Schritten sowie die beiden Ausweichmöglichkeiten. Die Sollantworten und administrativen Aufgaben bleiben im Test. Zum Export einen neuen Dateinamen wählen.

```sh
pnpm help:evaluate export /tmp/akribos-fragen.json
```

Für jede Frage erhält das zu prüfende Modell genau ihre Kandidaten und dieselbe Aufgabe: „Wähle die einzelne Anleitung, deren Schritte die Frage beantworten. Bei fehlender oder mehrdeutiger Zuordnung wähle unknown, bei Fragen außerhalb der Akribos-Bedienung outOfScope. Gib nur die Entscheidung als JSON zurück.“ Das Ergebnis ist ein Array. Jeder exportierte Fall benötigt genau eine Entscheidung. Das folgende Format zeigt die zulässigen Formen mit beispielhaften Fallnummern. Eine Karten-ID muss zum angebotenen Fall gehören.

```json
[
	{ "number": 3, "kind": "guide", "id": "bibelfrage" },
	{ "number": 8, "kind": "unknown" },
	{ "number": 11, "kind": "outOfScope" }
]
```

```sh
pnpm help:evaluate compare /tmp/akribos-entscheidungen.json
```

Der Vergleich arbeitet ohne Netzwerk und legt keine Nutzerkonten oder Datenbankeinträge an. Zusätzliche Felder, unbekannte IDs sowie fehlende oder doppelte Entscheidungen werden abgewiesen. Die kombinierte Messung ersetzt ausschließlich die unklaren lokalen Antworten der öffentlichen Vergleichsfälle. Sie berichtet direkte Antworten, richtige Zuordnungen, Präzision und Fehlerfälle. Ein gemessener Mehrwert verlangt zusätzliche richtige Direktantworten bei mindestens gleicher Präzision, weniger Gesamtfehlern und korrekten Grenzfällen.

## Optionales Modell

Das für Issue #287 vorgesehene Modell `@cf/meta/llama-3.2-3b-instruct` antwortet seit dem 20. November 2026 mit HTTP 410. Cloudflare nennt als kleine Ersatzmodelle Gemma 4 26B und Qwen 3.8 27B. Für diese Modelle liegen hier weder eine deutsche Vergleichsmessung noch eine verifizierte kostenlose Betriebs- und Tokengrenze vor. [Cloudflare-Abkündigung](https://developers.cloudflare.com/changelog/post/2026-11-05-planned-model-deprecations/)

Die Modellwahl bleibt eine eigene Betriebsentscheidung. Eine Freigabe für echte Bedienfragen erfordert zusätzlich zum synthetischen Vergleich den Nachweis der Eingabegrenze einschließlich Chattemplate und Schema, eine feste Ausgabelänge, atomare Konto-/IP-/UTC-Budgets und eine ausdrückliche Auswahl durch den angemeldeten Nutzer. Bis dahin steht die lokale Anleitungsauswahl zur Verfügung.
