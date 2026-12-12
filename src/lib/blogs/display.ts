export const blogStatus = {
	pending: 'Wartet auf Freigabe',
	approved: 'Freigegeben',
	suspended: 'Gesperrt'
} as const;
export const blogError = {
	invalid: 'Bitte prüfe die Eingaben und bestätige die Veröffentlichung.',
	conflict:
		'Die Vorschau oder die Blogeinstellungen wurden inzwischen geändert. Lade die Seite neu und prüfe die aktuelle Fassung.',
	slugTaken: 'Diese Adresse ist bereits vergeben. Wähle eine andere Adresse.',
	notApproved: 'Die Administration muss diesen Blog zuerst freigeben.',
	missing: 'Die Linkfreigabe ist nicht mehr verfügbar.'
} as const;
export const blogDate = new Intl.DateTimeFormat('de-DE', {
	dateStyle: 'long',
	timeZone: 'Europe/Berlin'
});
