import type { HelpArticle } from '../types';

export const readingPlans: HelpArticle = {
	id: 'leseplaene',
	topic: 'leseplaene',
	path: '/help/leseplaene',
	title: 'Lesepläne',
	description:
		'Lies das Johannesevangelium in zwei Wochen. Wähle deine Lesetage, lies unterwegs weiter und gib deine Vorlage an den Hauskreis weiter.',
	icon: 'calendar',
	audience: 'user',
	level: 'overview',
	keywords: [
		'Leseplan',
		'Bibelleseplan',
		'Leserhythmus',
		'Wochentage',
		'Lesefortschritt',
		'Gerätewechsel',
		'Nachholen',
		'Pausieren',
		'Vorlage teilen'
	],
	sections: [
		{
			id: 'erstellen',
			episode: 19,
			title: 'Einen Leseplan erstellen',
			html: `<ol>
				<li>Öffne im Konto-Menü des Browsers <a href="/leseplaene">Lesepläne</a>. Beim ersten Plan erscheint das Formular sofort. Hast du schon einen Plan, wähle <strong>Neuer Plan</strong>.</li>
				<li>Wähle eine Vorlage für die ganze Bibel, das Neue oder das Alte Testament. Für unser Beispiel klickst du oben auf <strong>Eigene Auswahl</strong>. Johannes 1 bis 21 ist bereits eingestellt.</li>
				<li>Gib dem Plan den Namen „Johannes in zwei Wochen“. Wähle unter <strong>Lesetage</strong> erneut <strong>Eigene Auswahl</strong>. Lass nur Montag, Mittwoch und Freitag aktiviert. Setze den <strong>Beginn</strong> auf einen Montag und die <strong>Dauer</strong> auf zwei Wochen.</li>
				<li>Die Vorschau zeigt die ersten drei von sechs Abschnitten. Mit <strong>Kapitel nach ihrer Verszahl gewichten</strong> liest du am ersten Mittwoch Johannes 5–6, ohne Gewichtung Johannes 5–7. Jedes Kapitel bleibt ganz.</li>
				<li>Lass die Gewichtung eingeschaltet und wähle <strong>Plan starten</strong>. Mit <strong>Abschnitt lesen</strong> öffnest du den Bibeltext für den ersten Lesetag, Johannes 1–4.</li>
			</ol>
			<p>Ab dem ersten Lesetag siehst du den aktiven Plan über dem Bibeltext. Liest du gerade an einer anderen Stelle, bringt dich <strong>Zum Abschnitt</strong> zurück.</p>
			<details><summary>Kann ich den Plan auch direkt in der App erstellen?</summary>
			<p>Ja. Öffne <strong>Mehr → Lesepläne</strong>. Tippe unter <strong>Neuen Leseplan erstellen</strong> auf <strong>Eigene Auswahl</strong>. Benenne den Plan, prüfe die Kapitel und tippe auf <strong>Weiter</strong>. Lege Dauer, Startdatum und Lesetage fest. Die Gewichtung heißt in der App <strong>Nach Versanzahl verteilen</strong>. Prüfe die Vorschau und tippe auf <strong>Plan starten</strong>.</p></details>`
		},
		{
			id: 'weiterlesen',
			episode: 20,
			title: 'Am Computer anfangen und in der App weiterlesen',
			html: `<ol>
				<li>Melde dich im Browser und in der App mit demselben Konto an. Wenn du Johannes 1–4 zu Ende gelesen hast, wähle im Browser über dem Bibeltext <strong>Gelesen</strong>. Damit hakst du den ganzen Abschnitt ab. Wenn du das Kapitel nur öffnest, bleibt der Abschnitt offen.</li>
				<li>Öffne in der App <strong>Mehr → Lesepläne</strong>. Fehlt der letzte Haken, prüfe die Verbindung und tippe auf <strong>Jetzt abgleichen</strong>. Wähle „Johannes in zwei Wochen“ und dann <strong>Im Reader lesen</strong>.</li>
				<li>Lies Johannes 5. Über <strong>Details → Joh 6 lesen</strong> gelangst du zum nächsten Kapitel. Wähle danach <strong>Details → Als gelesen markieren</strong>.</li>
				<li>Nach dem Abgleich siehst du im Browser „2 von 6 gelesen“. Als Nächstes folgt Johannes 7–9.</li>
			</ol>
			<p>Der Plan und dein Fortschritt gehören zum Konto. Die App behält ihre eigenen Tabs. Bist du dort zu einer anderen Stelle gewechselt, tippe über dem Text auf <strong>Fortsetzen</strong>.</p>
			<details><summary>Ich habe als Gast begonnen. Wie nehme ich meinen Plan mit?</summary>
			<p>Gastpläne bleiben im jeweiligen Browser oder auf dem Gerät. Melde dich dort an, wo du den Plan angelegt hast. Öffne <strong>Lesepläne</strong> und bestätige <strong>Gastpläne übernehmen</strong>. Damit verschiebst du die Gastpläne samt Verlauf in dein Konto.</p></details>`
		},
		{
			id: 'nachholen',
			episode: 21,
			title: 'Einen Lesetag nachholen und den Verlauf prüfen',
			html: `<ol>
				<li>Du hast den Freitag verpasst? Öffne im Browser <a href="/leseplaene">Lesepläne</a> und klicke unter <strong>Abschnitte</strong> auf die offene Stelle für Freitag, im Beispiel Johannes 7–9.</li>
				<li>Lies die Kapitel und wähle <strong>Gelesen</strong>. Holst du das am Samstag nach, bleibt der Freitag im Plan stehen. Im <strong>Verlauf</strong> zählt der Samstag, an dem du den Haken gesetzt hast.</li>
				<li>Wähle den Samstag im Monatskalender, um nur die Einträge dieses Tages zu sehen. In der App findest du unter <strong>Verlauf</strong> auch die Übersicht <strong>Letzte 7 Tage</strong>.</li>
				<li>Hast du versehentlich einen weiteren Abschnitt abgehakt, wähle im Webverlauf bei diesem Eintrag <strong>Wieder als offen markieren</strong>. Der Eintrag verschwindet aus dem Verlauf und der Abschnitt ist wieder offen.</li>
			</ol>
			<p>Für eine längere Pause wähle im Browser unter <strong>Plan verwalten</strong> erst <strong>Plan pausieren</strong> und später <strong>Plan fortsetzen</strong>. Deine bisherigen Haken und die geplanten Termine bleiben erhalten.</p>`
		},
		{
			id: 'teilen',
			episode: 22,
			title: 'Einen Leseplan mit dem Hauskreis teilen',
			html: `<ol>
				<li>Öffne im Browser unter <a href="/leseplaene">Meine Pläne</a> den Plan, den du weitergeben möchtest.</li>
				<li>Wähle unter <strong>Plan verwalten</strong> die Aktion <strong>Plan teilen</strong>. Prüfe den Plannamen, denn er ist im Link sichtbar. Wähle <strong>Link kopieren</strong> und schicke die Vorlage an deine Gruppe.</li>
				<li>Wer den Link öffnet, sieht <strong>Geteilte Vorlage übernehmen</strong> mit den Kapiteln, Lesetagen und Terminen. Jeder kann den Beginn anpassen und mit <strong>Plan starten</strong> eine eigene Kopie anlegen.</li>
			</ol>
			<p>Im Beispiel steht bei dir weiterhin „3 von 6 gelesen“. Die Kopie beginnt bei „0 von 6 gelesen“. Fortschritt und Verlauf bleiben privat. Für gemeinsame Gedanken zu einzelnen Versen könnt ihr eine <a href="/help/listen#gemeinsam-arbeiten">Stellensammlung mit Mitgliedern</a> anlegen.</p>`
		}
	]
};
