# Bedienfragen auf der Hilfeseite

Unter `/help#bedienhilfe` führt eine frei formulierte Frage zu einer redaktionellen Anleitung oder zu einer Auswahl passender Hilfelinks. Bei einer biblischen Frage zeigt die Hilfe, wie man selbst im Bibeltext recherchiert. Das Formular funktioniert auch ohne JavaScript.

Die 18 Aufgaben in `src/lib/server/help/guide-cards.ts` beziehen sich auf konkrete Abschnitte des Hilfekatalogs. Suchwörter und alternative Bezeichnungen dienen der Auswahl. Die Antwort übernimmt die Schritte der gewählten Aufgabe in redaktioneller Reihenfolge. Die feste Anleitung zur Bibelfrage kann einen kurzen Originalausschnitt als Suchbeispiel anzeigen. Jeder Hilfelink führt zum zugehörigen Abschnitt.

Die Frage wird als POST an die Akribos-Installation geschickt. Der Server liest das für die Sitzung zugängliche Hilfematerial und prüft bei angemeldeten Konten unmittelbar vor der Ausgabe erneut Rolle, Kontosperre und Sitzungsgültigkeit. Ein Rollenverlust verwirft die vorher berechnete Antwort. Der Text der Frage wird im Prozess für diese Antwort verarbeitet. Es gibt keinen Frageverlauf.

## Abnahme mit synthetischen Fragen

Die lokale Messung enthält 52 Bedienfragen zusätzlich zu Grenz- und Rollenfällen. Im Stand dieses PRs waren alle 44 Direktantworten richtig. Bei allen 52 Fragen fand sich die erwartete Anleitung unter den ersten drei Links. Diese Zahlen beschreiben den versionierten synthetischen Katalog.

```sh
pnpm exec vitest run --silent=false src/lib/server/help/questions.spec.ts
pnpm help:evaluate export /tmp/akribos-fragen.json
```

Der Export benötigt einen neuen Dateinamen. Er enthält das Modell, den Fingerabdruck des Anfrageprofils und die offenen öffentlichen Fälle. Zu jeder Fallnummer gehört in `request` genau der im Betrieb zulässige REST-Request-Body einschließlich aller Schritte der angebotenen Karten. Ein freigegebener Testbetreiber kann diese synthetischen Requests getrennt ausführen. Die Sollkarten bleiben im Test. Der Export und der Vergleich arbeiten offline.

Für den Vergleich Modell und Profil unverändert aus dem Export übernehmen. Alle exportierten Fallnummern brauchen je eine Entscheidung. Das Beispiel zeigt die drei zulässigen Formen. Bei `guide` muss die ID im Fall angeboten sein.

```json
{
	"model": "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
	"profile": "<Fingerabdruck aus diesem Export>",
	"decisions": [
		{ "number": 3, "kind": "guide", "id": "bibelfrage" },
		{ "number": 8, "kind": "unknown" },
		{ "number": 11, "kind": "outOfScope" }
	]
}
```

```sh
pnpm help:evaluate compare /tmp/akribos-entscheidungen.json
```

Fehlende, doppelte und fremde Fälle sowie unbekannte Felder und Karten werden abgewiesen. Die kombinierte Messung ersetzt ausschließlich die unklaren lokalen Antworten der öffentlichen Vergleichsfälle. Sie berichtet direkte Antworten, richtige Zuordnungen, Abdeckung, Präzision und Fehlerfälle. Die offenen Fälle werden zusätzlich getrennt ausgewertet. Der Vergleich gibt den Freigabewert `approval` nur bei zusätzlichen richtigen Direktantworten, mindestens gleicher Präzision, weniger Gesamtfehlern und korrekten Grenzfällen aus. Eine Testattrappe belegt keinen Modellmehrwert. Für diesen Stand liegt keine Messung mit einem echten Modell vor.

## Vorbereiteter Cloudflare-Selektor

Cloudflare hat das in Issue #287 vorgeschlagene Modell am 20. November 2026 abgeschaltet. Für den vorbereiteten Referenzadapter ist allein `@cf/meta/llama-3.3-70b-instruct-fp8-fast` zulässig. Dieses Modell unterstützt direkte Raw-Prompts und eine begrenzte Textausgabe. Der Adapter baut den vollständigen Llama-3.3-Prompt selbst, einschließlich aller Chatmarker, Regeln und des JSON-Ausgabeformats. Im serialisierten Datenfeld werden spitze Klammern escaped. [Abkündigung](https://developers.cloudflare.com/changelog/post/2026-11-05-planned-model-deprecations/) · [Modellschema](https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/) · [Raw-Prompting](https://developers.cloudflare.com/workers-ai/features/prompting/) · [Llama-3.3-Chatformat](https://www.llama.com/docs/model-cards-and-prompt-formats/llama3_3/)

Für den bytebasierten BPE-Tokenizer begrenzt die Länge des finalen Raw-Prompts in UTF-8-Bytes die Anzahl der Eingabetokens nach oben. Jede Verschmelzung verkleinert die Tokenzahl, auch mehrbyteige Sondermarker sind durch ihre Bytes abgedeckt. Der Adapter reserviert zusätzlich zwei Tokens für mögliche Start-/Endemarkierungen, erlaubt insgesamt höchstens 4.000 Eingabetokens und fordert maximal 96 Ausgabetokens des nicht schlussfolgernden Textmodells an. Bei Platzmangel entfallen ganze Kandidaten von hinten. Bibelfragenkarte und beide Ausweichentscheidungen bleiben immer im Prompt. Ist der Nachweis für eine Anfrage nicht erfüllt, bleibt sie lokal. Ein anderes Modell oder Providerformat braucht einen eigenen Nachweis. [Meta-Tokenizer](https://github.com/meta-llama/llama-models/blob/main/models/llama3/tokenizer.py)

Die Kostenrechnung verwendet 26.668 Neurons je Million Eingabetokens und 204.805 je Million Ausgabetokens. Reserviert wird die aufgerundete Obergrenze des tatsächlichen Prompts. Das Kontingent der Funktion beträgt 8.000 Neurons und höchstens 250 Aufrufe am UTC-Tag, dazu 5.000 Aufrufe im UTC-Kalendermonat. Je Konto gelten drei Aufrufe pro rollender Minute und 20 je UTC-Tag, je IP-Adresse sechs und 60. Eine gesperrte Datenbankzeile in der vorhandenen Tabelle `settings` serialisiert die komplette Reservierung über alle Instanzen. Zurück bleiben begrenzte Buchungen mit Uhrzeit, reservierten Neurons und getrennten HMACs für Konto und IP. Der nächste berechtigte Aufruf bereinigt abgelaufene Einträge. Neustarts und fehlgeschlagene Provideraufrufe setzen die Grenzen nicht zurück. Cloudflare nennt 10.000 kostenlose Neurons pro UTC-Tag, andere Anwendungen können dasselbe Kontingent beanspruchen. [Cloudflare-Preise und Rücksetzung](https://developers.cloudflare.com/workers-ai/platform/pricing/)

## Freigabe und Abschalten

Der Betrieb beginnt mit `HELP_AI_ENABLED=0`. Nach einem fachlich geprüften echten Vergleich mit synthetischen Fragen müssen Betreiber den Free-Plan des Zielkontos, das separate Token, die aktuellen Modellkonditionen und die Datenschutzhinweise prüfen. Der Anbieter erhält die selbst eingegebene Frage und öffentliche redaktionelle Kandidaten. Der Hinweis im Formular nennt Cloudflare und rät davon ab, private Angaben einzugeben. [Cloudflare-Datennutzung](https://developers.cloudflare.com/workers-ai/platform/data-usage/)

| Variable                         | Benötigter Wert                                                                     |
| -------------------------------- | ----------------------------------------------------------------------------------- |
| `HELP_AI_MODEL`                  | Exakte Modell-ID aus dem geprüften Export                                           |
| `HELP_AI_APPROVAL`               | Freigabewert des bestandenen Vergleichs für das geprüfte Profil                     |
| `HELP_AI_ACCOUNT_ID`             | Cloudflare-Konto im Free-Plan                                                       |
| `HELP_AI_CONFIRMED_FREE_ACCOUNT` | Dieselbe ID als ausdrückliche Bestätigung des tatsächlich geprüften Free-Plans      |
| `HELP_AI_TOKEN`                  | Separates, nur serverseitig verfügbares Workers-AI-Token                            |
| `HELP_AI_ENABLED`                | Nach Freigabe `1`. Zum Abschalten `0` setzen und die geänderte Konfiguration laden. |

Erst dann erscheint bei angemeldeten Konten eine zunächst leere Checkbox. Nur wenn jemand sie für die Frage auswählt und die lokale Zuordnung unklar bleibt, kommt der einmalige REST-Aufruf in Betracht. Er enthält keine Kontokennung oder Administrationskarten. Zeitüberschreitung, fehlendes Kontingent, ungültige Antwort oder Anbieterfehler führen zur lokalen Antwort. Es gibt keine automatische Wiederholung und keinen weiteren Anbieter.
