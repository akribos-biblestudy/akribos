/** Complete editorial tasks. Article and section IDs refer to the versioned help catalog. */
type HelpReference = [article: string, section: string];

export interface GuideCard {
	id: string;
	title: string;
	keywords: string[];
	steps: string[];
	references: [HelpReference, ...HelpReference[]];
	prerequisite?: string;
}

export const guideCards: GuideCard[] = [
	{
		id: 'parallel-lesen',
		title: 'Zwei Bibeln nebeneinander lesen',
		keywords: [
			'zwei übersetzungen vergleichen',
			'bibel kommentar nebeneinander',
			'kacheln spalten vergleich'
		],
		steps: [
			'Öffne im Reader die Kachelanordnung und wähle „Zwei Spalten“.',
			'Wähle in der ersten Kachel deine Bibel und über das Plus der zweiten Kachel die Vergleichsausgabe.',
			'Wähle über „Tabgruppe wechseln“ in beiden Tabs dieselbe Gruppe.'
		],
		references: [['werke-tabs-und-layouts', 'schnellstart']]
	},
	{
		id: 'tabs-entkoppeln',
		title: 'Zwei Stellen unabhängig lesen',
		keywords: [
			'tabs entkoppeln',
			'stellen unabhängig',
			'zweiter tab springt mit',
			'synchronisierung ausschalten'
		],
		steps: [
			'Öffne im Tab, der seine eigene Stelle behalten soll, „Tabgruppe wechseln“.',
			'Wähle „Keine“.',
			'Gib in diesem Tab die gewünschte Stelle ein.'
		],
		references: [['werke-tabs-und-layouts', 'gruppen']]
	},
	{
		id: 'stelle',
		title: 'Buch und Kapitel im Reader wählen',
		keywords: [
			'bibelstelle öffnen',
			'kapitel auswählen',
			'buchkürzel',
			'ohne tippen stelle finden'
		],
		steps: [
			'Öffne im Stellenfeld das Buchsymbol „Buch und Kapitel wählen“.',
			'Wähle das Testament und das Buchkürzel.',
			'Tippe oder klicke auf die Kapitelnummer.'
		],
		references: [['finden-und-weiterlesen', 'buch-kapitel-auswahl']]
	},
	{
		id: 'schrift',
		title: 'Die Leseschrift im Browser vergrößern',
		keywords: [
			'schriftgröße ändern',
			'größere buchstaben',
			'schrift kleiner',
			'bibeltext vergrößern',
			'handy text zu klein'
		],
		steps: [
			'Am Computer findest du A− und A+ oben im Reader. Auf einem schmalen Bildschirm öffne das Konto-Menü über das Personensymbol.',
			'Wähle A+ zum Vergrößern oder A− zum Verkleinern, bis du den Text gut lesen kannst.'
		],
		references: [['leseansicht-anpassen', 'textgroesse']]
	},
	{
		id: 'design',
		title: 'Das helle oder dunkle Design wählen',
		keywords: ['dunkelmodus', 'nachtmodus', 'dark mode', 'helles design', 'dunkler hintergrund'],
		steps: [
			'Suche im Kopfbereich nach dem Sonnen- oder Mondsymbol.',
			'Wähle „Dunkles Design“ oder „Helles Design“.'
		],
		references: [['leseansicht-anpassen', 'design']]
	},
	{
		id: 'wort-suchen',
		title: 'Ein Wort oder eine genaue Wortfolge suchen',
		keywords: [
			'wort suchen',
			'wortgruppe finden',
			'exakte phrase',
			'wortlaut anführungszeichen',
			'bibel durchsuchen'
		],
		steps: [
			'Wähle den Tab der Bibel, die du durchsuchen möchtest.',
			'Gib im Stellen- und Suchfeld dein Wort ein. Setze eine genaue Wortfolge in Anführungszeichen.',
			'Bestätige mit Enter. Öffne einen Treffer, um die Stelle im Zusammenhang zu lesen.'
		],
		references: [['woerter-und-strong-finden', 'suchausdruecke']]
	},
	{
		id: 'wortstudie',
		title: 'Eine Wortstudie mit Strong öffnen',
		keywords: [
			'strong nummer',
			'griechisches wort',
			'hebräisch lexikon',
			'grundtext wort untersuchen',
			'wortstudie'
		],
		prerequisite: 'Die gewählte Bibelausgabe enthält Strong-Zuordnungen.',
		steps: [
			'Öffne die Stelle in dieser Bibelausgabe.',
			'Klicke oder tippe auf das mit Strong verknüpfte Wort.',
			'Lies den Lexikoneintrag und vergleiche seine Vorkommen.'
		],
		references: [
			['wortstudie-durchfuehren', 'schnellstart'],
			['wortstudie-durchfuehren', 'vorkommen']
		]
	},
	{
		id: 'leseplan-erstellen',
		title: 'Einen Leseplan erstellen',
		keywords: [
			'Bibelleseplan anlegen',
			'Lesepläne',
			'Lesetage wählen',
			'Johannes in zwei Wochen',
			'Wochentage festlegen'
		],
		steps: [
			'Öffne im Konto-Menü „Lesepläne“. Falls du schon einen Plan hast, wähle „Neuer Plan“.',
			'Wähle eine Vorlage oder lege unter „Eigene Auswahl“ die Kapitel fest.',
			'Gib Lesetage, Beginn und Dauer an. Prüfe die Vorschau und wähle „Plan starten“.'
		],
		references: [['leseplaene', 'erstellen']]
	},
	{
		id: 'leseplan-weiterlesen',
		title: 'Einen Leseplan in der App weiterlesen',
		keywords: [
			'Leseplan synchronisieren',
			'Lesefortschritt abgleichen',
			'Gastpläne übernehmen',
			'am Handy fortsetzen'
		],
		steps: [
			'Melde dich im Browser und in der App mit demselben Konto an.',
			'Öffne in der App „Mehr → Lesepläne“. Wähle bei Bedarf „Jetzt abgleichen“.',
			'Tippe auf deinen Plan und dann auf „Im Reader lesen“.'
		],
		references: [['leseplaene', 'weiterlesen']]
	},
	{
		id: 'leseplan-nachholen',
		title: 'Einen verpassten Lesetag nachholen',
		keywords: [
			'Lesetag verpasst',
			'Leseverlauf ansehen',
			'Leseplan pausieren',
			'Haken zurücknehmen',
			'Abschnitt wieder als offen markieren'
		],
		steps: [
			'Öffne im Browser „Lesepläne“ und wähle unter „Abschnitte“ die offene Stelle.',
			'Wähle nach dem Lesen „Gelesen“. Im Verlauf siehst du den Tag, an dem du den Haken gesetzt hast.',
			'Einen versehentlichen Haken entfernst du im Verlauf mit „Wieder als offen markieren“.'
		],
		references: [['leseplaene', 'nachholen']]
	},
	{
		id: 'leseplan-teilen',
		title: 'Einen Leseplan teilen',
		keywords: [
			'Hauskreis gemeinsam lesen',
			'Vorlage weitergeben',
			'Leseplan verschicken',
			'Link zum Plan kopieren'
		],
		steps: [
			'Öffne den Plan im Browser. Wähle unter „Plan verwalten“ die Aktion „Plan teilen“.',
			'Wähle „Link kopieren“ und gib die Vorlage weiter. Jeder startet einen eigenen Plan. Dein Fortschritt bleibt privat.'
		],
		references: [['leseplaene', 'teilen']]
	},
	{
		id: 'arbeitsbereich',
		title: 'Die aktuelle Ansicht als Arbeitsbereich speichern',
		keywords: [
			'arbeitsbereich anlegen',
			'zusammenstellung speichern',
			'layout merken',
			'ansicht benennen'
		],
		prerequisite: 'Du bist angemeldet.',
		steps: [
			'Richte deine Tabs und Kacheln so ein, wie du sie später öffnen möchtest.',
			'Öffne „Arbeitsbereiche“ und wähle „Neuer Arbeitsbereich …“.',
			'Vergib einen Namen und bestätige mit „Anlegen“.'
		],
		references: [['arbeitsbereich-einrichten', 'anlegen']]
	},
	{
		id: 'markieren',
		title: 'Einen Vers farbig markieren',
		keywords: ['vers markieren', 'markierfarbe vers', 'verse hervorheben', 'textmarker bibel'],
		prerequisite: 'Du bist angemeldet.',
		steps: [
			'Öffne im Bibeltext das Versmenü über die Versnummer.',
			'Wähle eine Markierfarbe. Dieselbe Farbe noch einmal anzuwählen entfernt die Markierung.'
		],
		references: [['kopieren-markieren-und-wiederfinden', 'markieren']]
	},
	{
		id: 'notiz-anlegen',
		title: 'Eine neue Notiz schreiben',
		keywords: ['notiz erstellen', 'gedanken aufschreiben', 'neue notiz', 'beobachtung festhalten'],
		prerequisite: 'Du bist angemeldet.',
		steps: [
			'Öffne „Notizen & Ausarbeitungen“ und wechsle zu „Notizen“.',
			'Wähle „Neue Notiz“, gib ihr einen Titel und schreibe deinen Text.',
			'Warte auf die Anzeige „Gespeichert“.'
		],
		references: [['notizen-organisieren', 'schritte']]
	},
	{
		id: 'notiz-suchen',
		title: 'Eine eigene Notiz wiederfinden',
		keywords: [
			'notizen durchsuchen',
			'notiz finden',
			'notiz nach jahr filtern',
			'bibliothek suchen'
		],
		prerequisite: 'Du bist angemeldet.',
		steps: [
			'Öffne die Notizbibliothek.',
			'Gib unter „Dokumente durchsuchen …“ einen Begriff aus Titel oder Inhalt ein.',
			'Grenze die Auswahl bei Bedarf mit einer Bibelstelle oder einem Erstellungsjahr ein und wähle „Suchen“.'
		],
		references: [['notizen-organisieren', 'suche-filter']]
	},
	{
		id: 'notiz-zurueckholen',
		title: 'Eine gelöschte Notiz wiederherstellen',
		keywords: ['papierkorb', 'gelöschte notiz zurückholen', 'dokument versehentlich gelöscht'],
		prerequisite: 'Du bist angemeldet.',
		steps: [
			'Öffne den Papierkorb in der Notizbibliothek.',
			'Suche die Notiz. Setze bei Bedarf aktive Filter zurück.',
			'Wähle „Dokument wiederherstellen“.'
		],
		references: [['notizen-organisieren', 'papierkorb']]
	},
	{
		id: 'beitraege-verknuepfen',
		title: 'Eine andere Notiz mit @ verknüpfen',
		keywords: [
			'notizen verknüpfen',
			'beitrag verlinken',
			'erwähnung',
			'at zeichen eigene beiträge'
		],
		prerequisite: 'Du bearbeitest eine eigene Notiz oder Ausarbeitung im visuellen Editor.',
		steps: [
			'Tippe am Absatzanfang oder nach einem Leerzeichen ein @.',
			'Gib einen Teil des Titels des anderen Beitrags ein.',
			'Wähle den gewünschten Treffer per Klick oder mit Pfeiltasten und Enter.'
		],
		references: [['bibeltexte-verknuepfungen', 'erwaehnungen']]
	},
	{
		id: 'export',
		title: 'Eine Notiz als PDF, Word oder Markdown herunterladen',
		keywords: [
			'notiz exportieren',
			'ausarbeitung als pdf',
			'word datei herunterladen',
			'markdown export'
		],
		prerequisite: 'Du hast die vollständige Dokumentseite geöffnet.',
		steps: [
			'Warte, bis im Editor „Gespeichert“ steht.',
			'Öffne „Exportieren“.',
			'Wähle Markdown, Word oder PDF und öffne die heruntergeladene Datei.'
		],
		references: [['dokumente-exportieren', 'schritte']]
	},
	{
		id: 'sammlung-anlegen',
		title: 'Eine Stellensammlung anlegen',
		keywords: ['stellensammlung erstellen', 'verse sammeln', 'liste bibelstellen', 'neue sammlung'],
		prerequisite: 'Du bist angemeldet.',
		steps: [
			'Öffne unter „Notizen & Ausarbeitungen“ die Stellensammlungen.',
			'Gib einen Titel ein und wähle „Neue Stellensammlung“.',
			'Trage auf der Sammlungsseite eine Stelle ein und bestätige „Zur Stellensammlung hinzufügen“.'
		],
		references: [['stellensammlung-anlegen', 'schritte']]
	},
	{
		id: 'sammlung-teilen',
		title: 'Eine Stellensammlung per Leselink teilen',
		keywords: [
			'sammlung teilen',
			'leselink stellensammlung',
			'verse ohne anmeldung teilen',
			'leselink kopieren'
		],
		prerequisite:
			'Die Stellensammlung gehört dir. Über den Link können andere auch Kommentare in der Sammlung lesen.',
		steps: [
			'Öffne unten auf der Sammlungsseite den Bereich „Teilen“.',
			'Wähle „Teilen“.',
			'Kopiere den angezeigten Leselink für die gewünschten Leser.'
		],
		references: [['gemeinsam-arbeiten', 'leselink']]
	},
	{
		id: 'backup',
		title: 'Eine Datenbanksicherung herunterladen',
		keywords: ['datenbank sichern', 'sofort-backup', 'backup herunterladen', 'sicherung erstellen'],
		prerequisite: 'Du bist als Administrator angemeldet.',
		steps: [
			'Öffne „Administration“ und dort „Backup“.',
			'Wähle im Abschnitt „Sofort-Backup“ die Aktion „Backup herunterladen“.',
			'Warte, bis der Download vollständig ist, und bewahre die Datei geschützt auf.'
		],
		references: [['backups-einrichten', 'sofort']]
	},
	{
		id: 'bibelfrage',
		title: 'Eine biblische Frage mit den Werkzeugen untersuchen',
		keywords: [],
		steps: [
			'Wähle den Tab der Bibel, die du durchsuchen möchtest.',
			'Gib einen passenden Suchbegriff in das Stellen- und Suchfeld ein und bestätige mit Enter.',
			'Öffne einen Treffer und lies seinen Zusammenhang. Über die Buchverteilung kannst du die Treffer eingrenzen.',
			'Wenn die Ausgabe Strong-Zuordnungen enthält, öffne am betreffenden Wort die Wortstudie.'
		],
		references: [
			['woerter-und-strong-finden', 'schnellstart'],
			['wortstudie-durchfuehren', 'schnellstart']
		]
	}
];
