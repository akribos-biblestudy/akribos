import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { strToU8, zipSync } from 'fflate';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { createDb } from '../src/lib/server/db/client.ts';
import { users } from '../src/lib/server/db/schema.ts';
import { hashPassword } from '../src/lib/server/auth/password.ts';
import { testDatabaseUrl } from '../scripts/lib/test-database.ts';

const PASSWORD = 'ein-sicheres-passwort';

test('Word import previews formatted text and confirms a private editable note', async ({
	page
}) => {
	await loginNewReader(page);
	const title = 'Meine Word Notiz';
	const buffer = await Packer.toBuffer(
		new Document({
			sections: [
				{
					children: [
						new Paragraph({ text: 'Gottes Liebe', heading: HeadingLevel.HEADING_1 }),
						new Paragraph({
							children: [
								new TextRun({ text: 'Joh 3,16', bold: true }),
								new TextRun(' bleibt im Text.')
							]
						}),
						new Paragraph({ text: 'Ein Listenpunkt', bullet: { level: 0 } })
					]
				}
			]
		})
	);
	await page.goto('/notes/import');
	await page.getByLabel('Word-/Markdown-Dateien oder ZIP-Archiv').setInputFiles({
		name: `${title}.docx`,
		mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
		buffer
	});
	await page.getByRole('button', { name: 'Importvorschau erstellen' }).click();
	const preview = page.getByTestId('import-preview');
	await expect(preview.getByRole('heading', { name: 'Gottes Liebe', exact: true })).toBeVisible();
	await expect(preview.locator('ul').getByText('Ein Listenpunkt')).toBeVisible();
	await expect(preview).toContainText('Bilder, Anlagen und Kommentare werden ausgelassen');
	const before = await (await page.request.get('/api/documents?q=Meine%20Word%20Notiz')).json();
	expect(before.documents).toHaveLength(0);
	const tamperedStatus = await page.evaluate(async () => {
		const form = document.querySelector<HTMLFormElement>('form[action="?/confirm"]')!;
		const payload = new FormData(form);
		payload.set(
			'sourcePackage',
			JSON.stringify([{ filename: 'Manipuliert.docx', source: btoa('invalid ZIP') }])
		);
		return (
			await fetch(form.action, { method: 'POST', body: payload, headers: { accept: 'text/html' } })
		).status;
	});
	expect(tamperedStatus).toBe(400);
	await preview.getByRole('button', { name: 'Als privates Dokument importieren' }).click();
	await expect(page).toHaveURL(/\/notes\/[0-9a-f-]+/u);
	await expect(page.getByText('Aus Word importiert')).toBeVisible();
	const id = new URL(page.url()).pathname.split('/').at(-1)!;
	const saved = await (await page.request.get(`/api/documents/${id}`)).json();
	expect(saved.document).toMatchObject({
		title,
		kind: 'note',
		visibility: 'private',
		source: 'word',
		sourceFilename: `${title}.docx`
	});
	expect(saved.document.bodyMarkdown).toContain('# Gottes Liebe');
	await page.reload();
	await expect(page.locator('.tiptap')).toContainText('Joh 3,16 bleibt im Text.');
});

test('personal board columns can be managed, used in the editor, exported and deleted without losing cards', async ({
	page,
	browser
}) => {
	await loginNewReader(page);
	await page.goto('/sermons');
	await expect(page.locator('.board-column')).toHaveCount(5);

	await expect(page.getByRole('button', { name: 'Spalten bearbeiten' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Spalte hinzufügen', exact: true }).click();
	await page.getByRole('textbox', { name: 'Neue Spalte', exact: true }).fill('Teamprüfung');
	await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click();
	let customColumn = page.getByRole('group', { name: 'Teamprüfung', exact: true });
	await expect(customColumn).toBeVisible();
	const columnId = (await customColumn.getAttribute('data-column-id'))!;
	await customColumn
		.getByRole('button', { name: 'Spalte Teamprüfung umbenennen', exact: true })
		.click();
	await customColumn.getByRole('textbox', { name: 'Spaltenname' }).fill('Verwerfen');
	await customColumn.getByRole('textbox', { name: 'Spaltenname' }).press('Escape');
	await expect(
		customColumn.getByRole('button', { name: 'Spalte Teamprüfung umbenennen', exact: true })
	).toBeVisible();
	await customColumn
		.getByRole('button', { name: 'Spalte Teamprüfung umbenennen', exact: true })
		.press('Enter');
	await customColumn.getByRole('textbox', { name: 'Spaltenname' }).fill('Feedback');
	await customColumn.getByRole('textbox', { name: 'Spaltenname' }).press('Enter');
	customColumn = page.getByRole('group', { name: 'Feedback', exact: true });
	await expect(customColumn).toBeVisible();
	const create = page.locator('[data-tour-target="sermon-create"]');
	await create.getByLabel('Titel').fill('Meine Team-Ausarbeitung');
	await create.getByRole('button', { name: 'Erstellen', exact: true }).click();
	await expect(page).toHaveURL(/\/notes\/[0-9a-f-]+/u);
	const id = new URL(page.url()).pathname.split('/').at(-1)!;
	const workflow = page.getByTestId('sermon-workflow');
	await workflow.getByLabel('Arbeitsstand').selectOption(columnId);
	await workflow.getByRole('button', { name: 'Arbeitsstand speichern' }).click();
	await expect(workflow.getByText('Gespeichert', { exact: true })).toBeVisible();
	const exported = await (await page.request.get(`/notes/${id}/export.md`)).text();
	expect(exported).toContain('statusName: Feedback');
	await page.goto('/sermons');
	// Reorder by dragging the column title, using the same gesture as a card drag below.
	const header = customColumn.locator('.column-title span');
	await header.scrollIntoViewIfNeeded();
	const source = await header.boundingBox();
	const target = await page
		.getByRole('group', { name: 'Gehalten', exact: true })
		.locator('.column-header')
		.boundingBox();
	const sorted = page.waitForResponse(
		(response) => response.request().method() === 'POST' && response.url().includes('?/columns')
	);
	await page.mouse.move(source!.x + source!.width / 2, source!.y + source!.height / 2);
	await page.mouse.down();
	await page.mouse.move(target!.x + 20, target!.y + target!.height / 2, { steps: 25 });
	await page.mouse.up();
	expect((await sorted).ok()).toBe(true);
	await expect(page.locator('.board-column').nth(4)).toHaveAttribute('aria-label', 'Feedback');
	await page.reload();
	await expect(page.locator('.board-column').nth(4)).toHaveAttribute('aria-label', 'Feedback');
	await expect(
		customColumn.getByRole('heading', { name: 'Meine Team-Ausarbeitung' })
	).toBeVisible();
	await page.goto(`/sermons?status=${columnId}`);
	await expect(
		page.getByRole('heading', { name: 'Meine Team-Ausarbeitung', exact: true })
	).toBeVisible();

	const otherContext = await browser.newContext();
	try {
		const other = await otherContext.newPage();
		await loginNewReader(other);
		await other.goto('/sermons');
		await expect(other.locator('.board-column')).toHaveCount(5);
		const foreignMove = await other.request.post('/sermons?/columns', {
			headers: { origin: new URL(other.url()).origin, accept: 'application/json' },
			form: { boardRevision: '1', columnAction: 'rename', columnId, name: 'Fremd' }
		});
		expect(await foreignMove.json()).toMatchObject({ type: 'failure', status: 400 });
		await other.goto('/notes/import');
		await other
			.getByLabel('Word-/Markdown-Dateien oder ZIP-Archiv')
			.setInputFiles({ name: 'team.md', mimeType: 'text/markdown', buffer: Buffer.from(exported) });
		await other.getByRole('button', { name: 'Importvorschau erstellen' }).click();
		await other.getByRole('button', { name: 'Als privates Dokument importieren' }).click();
		await other.goto('/sermons');
		await expect(
			other
				.getByRole('group', { name: 'Feedback', exact: true })
				.getByRole('heading', { name: 'Meine Team-Ausarbeitung', exact: true })
		).toBeVisible();
	} finally {
		await otherContext.close();
	}

	await page.goto('/sermons');
	await page.getByRole('button', { name: 'Spaltenaktionen für Feedback', exact: true }).click();
	await page.getByRole('menuitem', { name: 'Spalte löschen', exact: true }).click();
	const deletion = page.getByRole('dialog');
	await deletion.getByRole('combobox', { name: 'Zielspalte' }).selectOption('research');
	await deletion.getByRole('button', { name: 'Verschieben und löschen' }).click();
	await expect(page.locator('.board-column')).toHaveCount(5);
	await expect(
		page
			.getByRole('group', { name: 'Recherche', exact: true })
			.getByRole('heading', { name: 'Meine Team-Ausarbeitung', exact: true })
	).toBeVisible();
	await page.reload();
	await expect(page.getByRole('group', { name: 'Feedback', exact: true })).toHaveCount(0);
	await page.setViewportSize({ width: 390, height: 844 });
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
		true
	);
});

test('a whole sermon card can be dragged by touch without moving its column', async ({
	browser
}) => {
	const context = await browser.newContext({
		viewport: { width: 390, height: 844 },
		hasTouch: true,
		isMobile: true
	});
	try {
		const page = await context.newPage();
		await loginNewReader(page);
		await page.goto('/sermons');
		const create = page.locator('[data-tour-target="sermon-create"]');
		await create.getByLabel('Titel').fill('Ausarbeitung per Touch verschieben');
		await create.getByRole('button', { name: 'Erstellen', exact: true }).click();
		await expect(page.getByTestId('document-editor')).toBeVisible();
		await page.goto('/sermons');
		const card = page.getByTestId('sermon-card');
		await card.scrollIntoViewIfNeeded();
		const source = await card.getByRole('heading').boundingBox();
		const target = await page
			.getByRole('group', { name: 'Recherche', exact: true })
			.locator('.card-list')
			.boundingBox();
		const startX = source!.x + source!.width / 2;
		const endX = Math.min(target!.x + 35, 370);
		const y = source!.y + source!.height / 2;
		const cdp = await context.newCDPSession(page);
		const moved = page.waitForResponse(
			(response) => response.request().method() === 'POST' && response.url().includes('?/move')
		);
		await cdp.send('Input.dispatchTouchEvent', {
			type: 'touchStart',
			touchPoints: [{ x: startX, y }]
		});
		// Hold through the library's delay so ordinary swiping remains available for scrolling.
		await page.waitForTimeout(250);
		for (let step = 1; step <= 15; step++) {
			await cdp.send('Input.dispatchTouchEvent', {
				type: 'touchMove',
				touchPoints: [{ x: startX + ((endX - startX) * step) / 15, y }]
			});
			await page.waitForTimeout(25);
		}
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
		expect((await moved).ok()).toBe(true);
		await expect(card).toHaveAttribute('data-sermon-status', 'research');
		await expect(page).toHaveURL('/sermons');
		await page.reload();
		await expect(card).toHaveAttribute('data-sermon-status', 'research');
		await expect(page.locator('.board-column').first()).toHaveAttribute('data-column-id', 'idea');
	} finally {
		await context.close();
	}
});

test('note pagination limits cards and preserves filters while tag search reveals collapsed groups', async ({
	page
}) => {
	await loginNewReader(page);
	await page.goto('/notes/import');
	await page.getByLabel('Word-/Markdown-Dateien oder ZIP-Archiv').setInputFiles(
		Array.from({ length: 25 }, (_, index) => ({
			name: `seite-${index}.md`,
			mimeType: 'text/markdown',
			buffer: Buffer.from(
				`---\ntitle: Seitennotiz ${index}\ntags: [Sammlung/Untergruppe]\n---\nJoh 3,16 Paginationtext`
			)
		}))
	);
	await page.getByRole('button', { name: 'Importvorschau erstellen' }).click();
	await page.getByRole('button', { name: 'Als privates Dokument importieren' }).click();
	await expect(page).toHaveURL('/notes');
	await expect(page.getByRole('heading', { name: /^Seitennotiz / })).toHaveCount(24);
	await expect(page.getByRole('link', { name: /^Untergruppe / })).toHaveCount(0);
	const search = page.getByRole('searchbox', { name: 'Schlagwörter suchen' });
	await search.fill('unterGRUPPE');
	await expect(page.getByRole('link', { name: /^Sammlung / })).toBeVisible();
	await expect(page.getByRole('link', { name: /^Untergruppe / })).toBeVisible();
	await search.fill('nichtvorhanden');
	await expect(page.getByText('Keine passenden Schlagwörter gefunden.')).toBeVisible();
	await search.fill('');
	await expect(page.getByRole('link', { name: /^Untergruppe / })).toHaveCount(0);
	await page.goto('/notes?q=Paginationtext&tag=Sammlung&passage=Joh3,16');
	const pageNavigation = page.getByRole('navigation', { name: 'Notizseiten' });
	await expect(page.locator('.document-results + nav')).toHaveCount(1);
	await pageNavigation.scrollIntoViewIfNeeded();
	expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
	await page
		.getByRole('navigation', { name: 'Notizseiten' })
		.getByRole('link', { name: 'Weiter' })
		.click();
	await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
	await expect(page.getByText('Seite 2 von 2', { exact: true })).toBeVisible();
	await expect(page.getByRole('heading', { name: /^Seitennotiz / })).toHaveCount(1);
	expect(new URL(page.url()).searchParams.get('tag')).toBe('Sammlung');
	expect(new URL(page.url()).searchParams.get('q')).toBe('Paginationtext');
	expect(new URL(page.url()).searchParams.get('passage')).toBe('Joh3,16');
	await page.reload();
	await expect(page.getByRole('heading', { name: /^Seitennotiz / })).toHaveCount(1);
	const secondPageUrl = page.url();
	await page
		.getByRole('heading', { name: /^Seitennotiz / })
		.getByRole('link')
		.click();
	const title = page.getByRole('textbox', { name: 'Titel', exact: true });
	await expect(title).toBeFocused();
	await title.fill('Seitennotiz umbenannt');
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Seitennotiz umbenannt' })).toBeVisible();
	await expect(page).toHaveURL(secondPageUrl);
	await page.getByRole('link', { name: '„Seitennotiz umbenannt“ öffnen' }).click();
	await page.getByRole('link', { name: 'Zur Notizbibliothek' }).click();
	await expect(page).toHaveURL(secondPageUrl);
	await page.goBack();
	await expect(page.getByTestId('document-editor')).toBeVisible();
	await page.goForward();
	await expect(page).toHaveURL(secondPageUrl);
	await page
		.getByRole('navigation', { name: 'Schlagwörter' })
		.getByRole('link', { name: 'Alle', exact: true })
		.click();
	await expect(page).toHaveURL((url) => !url.searchParams.has('page'));
	await expect(page.getByRole('heading', { name: /^Seitennotiz / })).toHaveCount(24);
});

test('notes and sermons convert both ways without losing text or sermon metadata', async ({
	page
}) => {
	await loginNewReader(page);
	const id = await createNoteFromLibrary(page);
	await page.getByRole('button', { name: 'Konto-Menü' }).click();
	await expect(
		page.getByRole('menuitem', { name: 'Notizen & Ausarbeitungen', exact: true })
	).toBeVisible();
	await page.keyboard.press('Escape');
	await page.getByLabel('Titel').fill('Wechselnotiz');
	await page.getByRole('tab', { name: 'Markdown' }).click();
	await page.getByRole('textbox', { name: 'Markdown' }).fill('Ungespeicherter Text mit Joh 3,16.');
	await page.getByRole('button', { name: 'In Ausarbeitung umwandeln', exact: true }).click();
	await expect(page.getByTestId('sermon-workflow')).toBeVisible();
	const read = async () => (await (await page.request.get(`/api/documents/${id}`)).json()).document;
	let document = await read();
	expect(document).toMatchObject({
		id,
		kind: 'sermon',
		title: 'Wechselnotiz',
		bodyMarkdown: 'Ungespeicherter Text mit Joh 3,16.\n',
		sermonStatus: 'idea'
	});
	const staleRevision = document.revision;
	const updated = await page.request.patch(`/api/documents/${id}`, {
		data: {
			revision: document.revision,
			title: document.title,
			markdown: document.bodyMarkdown,
			sermonStatus: 'ready',
			sermonDate: '06.09.2026',
			sermonFormat: 'children',
			sermonSeries: 'Erhaltene Serie'
		}
	});
	expect(updated.ok(), await updated.text()).toBe(true);
	const stale = await page.request.post(`/notes/${id}?/changeKind`, {
		headers: { origin: new URL(page.url()).origin },
		form: { revision: String(staleRevision), kind: 'note' }
	});
	expect(await stale.json()).toMatchObject({ type: 'failure', status: 409 });
	await page.reload();
	await page.getByRole('button', { name: 'In Notiz umwandeln', exact: true }).click();
	await expect(page.getByTestId('sermon-workflow')).toHaveCount(0);
	document = await read();
	expect(document).toMatchObject({
		id,
		kind: 'note',
		sermonStatus: 'ready',
		sermonFormat: 'children',
		sermonSeries: 'Erhaltene Serie'
	});
	expect(document.sermonDate).toContain('2026-09-06');
	await page.goto('/notes');
	await expect(page.getByRole('heading', { name: 'Wechselnotiz', exact: true })).toBeVisible();
	await page.goto(`/notes/${id}`);
	await page.getByRole('button', { name: 'In Ausarbeitung umwandeln', exact: true }).click();
	await expect(page.getByTestId('sermon-workflow')).toBeVisible();
	expect(await read()).toMatchObject({
		id,
		kind: 'sermon',
		sermonStatus: 'ready',
		sermonFormat: 'children',
		sermonSeries: 'Erhaltene Serie',
		bodyMarkdown: document.bodyMarkdown
	});
	await page.goto('/notes');
	await expect(page.getByRole('heading', { name: 'Wechselnotiz', exact: true })).toHaveCount(0);
	await page.goto('/sermons');
	await expect(page.getByText('Wechselnotiz', { exact: true })).toBeVisible();
});

test('conversion rejects foreign documents and requires explicit unpublishing', async ({
	page
}) => {
	await loginAs(page, SEED_READER);
	const foreign = await page.request.post(`/notes/${SEED_ADMIN_PUBLISHED_NOTE_ID}?/changeKind`, {
		headers: { origin: new URL(page.url()).origin },
		form: { revision: '1', kind: 'sermon' }
	});
	expect(foreign.status()).toBe(404);
	await page.context().clearCookies();
	await loginAs(page, SEED_ADMIN);
	await page.goto(`/notes/${SEED_ADMIN_PUBLISHED_NOTE_ID}`);
	await expect(
		page.getByRole('button', { name: 'In Ausarbeitung umwandeln', exact: true })
	).toBeDisabled();
	const { document } = await (
		await page.request.get(`/api/documents/${SEED_ADMIN_PUBLISHED_NOTE_ID}`)
	).json();
	const rejected = await page.request.post(`/notes/${SEED_ADMIN_PUBLISHED_NOTE_ID}?/changeKind`, {
		headers: { origin: new URL(page.url()).origin },
		form: { revision: String(document.revision), kind: 'sermon' }
	});
	const rejection = await rejected.json();
	expect(rejection).toMatchObject({ type: 'failure', status: 400 });
	expect(JSON.stringify(rejection)).toContain('publishedConversion');
});

test('the current-passage library finds imported notes and sermons by body references without anchors', async ({
	page,
	browser
}) => {
	await loginNewReader(page);
	const titles = ['Fließtextnotiz', 'Fließtextpredigt', 'Nur Code', 'Anderer Vers'] as const;
	await page.goto('/notes/import');
	await page.getByLabel('Word-/Markdown-Dateien oder ZIP-Archiv').setInputFiles([
		{
			name: 'notiz.md',
			mimeType: 'text/markdown',
			buffer: Buffer.from(
				`---\ntitle: ${titles[0]}\ntype: note\n---\n[Johannes 3,15-17](http://strongs.de/joh3,15)`
			)
		},
		{
			name: 'predigt.md',
			mimeType: 'text/markdown',
			buffer: Buffer.from(`---\ntitle: ${titles[1]}\ntype: sermon\n---\nJohannes **3,16**`)
		},
		{
			name: 'anderer-vers.md',
			mimeType: 'text/markdown',
			buffer: Buffer.from(`---\ntitle: ${titles[3]}\n---\nJohannes 3,1`)
		},
		{
			name: 'code.md',
			mimeType: 'text/markdown',
			buffer: Buffer.from(`---\ntitle: ${titles[2]}\n---\n\`Joh 3,16\``)
		}
	]);
	await page.getByRole('button', { name: 'Importvorschau erstellen' }).click();
	await page.getByRole('button', { name: 'Als privates Dokument importieren' }).click();
	await expect(page).toHaveURL('/notes');
	await page.goto('/notes?passage=Joh3,16');
	await expect(page.getByRole('heading', { name: titles[0], exact: true })).toBeVisible();
	await expect(page.getByRole('heading', { name: titles[2], exact: true })).toHaveCount(0);
	await page.goto('/Joh3,16');
	await page.getByTestId('layout-picker').click();
	await page.getByTestId('reader-notes-sidecar-toggle').click();
	const sidecar = page.getByTestId('reader-notes-sidecar');
	await sidecar.getByLabel('Nur Notizen zum aktuellen Kapitel').check();
	const library = sidecar.getByTestId('reader-notes-library');
	await expect(library.getByText(titles[0], { exact: true })).toBeVisible();
	await expect(library.getByText(titles[1], { exact: true })).toBeVisible();
	await expect(library.getByText(titles[2], { exact: true })).toHaveCount(0);
	await expect(library.getByText(titles[3], { exact: true })).toBeVisible();
	const filtered = await page.request.get(
		'/api/documents?passage=Joh3,16&resource=SEEDPLAIN&kind=sermon'
	);
	expect(filtered.headers()['cache-control']).toBe('private, no-store');
	expect((await filtered.json()).documents.map((row: { title: string }) => row.title)).toEqual([
		titles[1]
	]);
	const all = await (await page.request.get('/api/documents')).json();
	const noteId = all.documents.find((row: { title: string }) => row.title === titles[0]).id;
	const detail = await page.evaluate(async (id) => {
		const response = await fetch(`/api/v1/documents/${id}`);
		if (!response.ok) throw new Error(`document detail: ${response.status}`);
		return response.json();
	}, noteId);
	expect(detail.passages).toEqual([]);
	const stranger = await browser.newContext();
	const strangerPage = await stranger.newPage();
	await loginAs(strangerPage, SEED_ADMIN);
	const strangerRows = await (
		await strangerPage.request.get('/api/documents?passage=Joh3,16')
	).json();
	expect(strangerRows.documents.map((row: { id: string }) => row.id)).not.toContain(noteId);
	await stranger.close();
	const changed = await page.request.patch(`/api/documents/${noteId}`, {
		data: {
			revision: detail.revision,
			title: detail.title,
			markdown: 'Die Referenz wurde entfernt.'
		}
	});
	expect(changed.ok(), await changed.text()).toBe(true);
	const after = await (await page.request.get('/api/documents?passage=Joh3,16')).json();
	expect(after.documents.map((row: { title: string }) => row.title)).toEqual([titles[1]]);
});

function uniqueEmail(): string {
	return `e2e-reader-note-${Math.random().toString(36).slice(2, 10)}@example.com`;
}

async function loginNewReader(page: import('@playwright/test').Page): Promise<void> {
	const email = uniqueEmail();
	// These scenarios test documents, not signup. Isolated verified fixtures avoid exhausting
	// the shared runner IP's registration quota, especially when a different suite retries.
	const { db, client } = createDb(
		process.env.E2E_DATABASE_URL ??
			testDatabaseUrl(
				process.env.DATABASE_URL ?? 'postgres://strongs:strongs@localhost:5432/strongs'
			),
		{ max: 1 }
	);
	try {
		await db.insert(users).values({
			email,
			passwordHash: await hashPassword(PASSWORD),
			displayName: 'Reader Notes E2E',
			emailVerifiedAt: new Date(),
			tourCompletedAt: new Date()
		});
	} finally {
		await client.end();
	}
	await page.goto('/login?redirectTo=%2Faccount');
	await page.getByLabel('E-Mail-Adresse').fill(email);
	await page.getByRole('button', { name: 'Weiter', exact: true }).click();
	await page.getByLabel('Passwort', { exact: true }).fill(PASSWORD);
	await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
	await expect(page).toHaveURL(/\/account$/);
}

test('a reader verse creates and reopens a translation-specific unified note', async ({ page }) => {
	await loginNewReader(page);
	await page.goto('/Joh3,16');
	const title = `Kontextnotiz aus dem Reader ${RUN_ID}`;
	const bodyMarker = `sidecar-autosave-${RUN_ID}`;

	// Opening from the layout menu starts at the currently visible verse, without requiring its
	// contextual menu, and exposes the filterable personal library.
	await page.getByTestId('layout-picker').click();
	await page.getByTestId('reader-notes-sidecar-toggle').click();
	const sidecar = page.getByTestId('reader-notes-sidecar');
	await expect(sidecar.getByTestId('reader-notes-current-context')).toContainText('Johannes 3,16');
	await expect(sidecar.getByTestId('reader-notes-sidecar-create')).toBeVisible();
	await expect(sidecar).not.toContainText('Für diese Stelle ist noch keine Notiz verknüpft.');
	await expect(sidecar.getByText('Keine passenden Dokumente gefunden.')).toBeVisible();
	await expect(sidecar.getByLabel('Dokumenttyp filtern')).toHaveCount(0);
	await expect(sidecar.getByLabel('Tag filtern')).toBeVisible();
	await expect(sidecar.getByLabel('Übersetzungsbezug')).toHaveValue('SEEDDE');

	const readerUrl = page.url();
	await sidecar.getByTestId('reader-notes-sidecar-create').click();
	await expect(page).toHaveURL(readerUrl);
	await expect(sidecar.getByTestId('reader-notes-sidecar-editor')).toBeVisible();
	await sidecar.getByTestId('reader-notes-sidecar-title').fill(title);
	await sidecar.getByRole('tab', { name: 'Markdown' }).click();
	const body = sidecar.getByTestId('reader-notes-sidecar-body-markdown');
	const save = page.waitForResponse(
		(response) =>
			response.request().method() === 'PATCH' &&
			/\/api\/documents\/[0-9a-f-]+$/.test(response.url()) &&
			(response.request().postData()?.includes(bodyMarker) ?? false)
	);
	await body.fill(`## Beobachtung\n\n${bodyMarker}\n`);
	expect((await save).ok()).toBe(true);
	await expect(sidecar.getByTestId('reader-notes-sidecar-save-status')).toHaveText('Gespeichert');

	// The sidecar maximizes the existing editor, including a pending edit and the same save queue.
	await body.press('Control+Shift+f');
	const zen = page.getByRole('dialog', { name: 'Zen-Modus', exact: true });
	await expect(zen).toBeVisible();
	await expect(zen.getByTestId('reader-notes-sidecar-body-markdown')).toHaveValue(
		new RegExp(bodyMarker)
	);
	await expect(zen.getByTestId('document-counts')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(zen).toHaveCount(0);
	await expect(sidecar.getByTestId('reader-notes-sidecar-body-markdown')).toHaveValue(
		new RegExp(bodyMarker)
	);

	const fullEditorHref = await sidecar
		.getByRole('link', { name: 'Im vollständigen Notiz-Editor öffnen' })
		.getAttribute('href');
	expect(fullEditorHref).toMatch(/^\/notes\/[0-9a-f-]+\?returnTo=/);
	const documentId = new URL(fullEditorHref!, page.url()).pathname.split('/').at(-1)!;
	const detail = await page.evaluate(async (id) => {
		const response = await fetch(`/api/v1/documents/${id}`);
		return { status: response.status, body: await response.json() };
	}, documentId);
	expect(detail.status).toBe(200);
	expect(detail.body).toMatchObject({
		id: documentId,
		title,
		passages: [expect.objectContaining({ resourceId: 'SEEDDE' })]
	});

	// Notes remain accessible through the sidecar without markers or underlines in Bible text.
	await sidecar.getByRole('button', { name: 'Notizbereich schließen' }).click();
	await expect(sidecar).toBeHidden();
	await expect(page.locator('.reader-note-indicator, .has-document-notes')).toHaveCount(0);
	await page.getByTestId('layout-picker').click();
	await page.getByTestId('reader-notes-sidecar-toggle').click();
	await expect(sidecar.getByTestId('reader-notes-sidecar-title')).toHaveValue(title);
	const resizeHandle = page.getByTestId('reader-notes-sidecar-resize');
	const widthBeforeKeyboardResize = await sidecar.evaluate(
		(element) => element.getBoundingClientRect().width
	);
	await resizeHandle.focus();
	await resizeHandle.press('ArrowLeft');
	await expect
		.poll(() => sidecar.evaluate((element) => element.getBoundingClientRect().width))
		.toBeGreaterThan(widthBeforeKeyboardResize);

	// The same owned document resumes after reload, without putting its id in the Reader URL.
	await page.reload();
	await expect(sidecar.getByTestId('reader-notes-sidecar-title')).toHaveValue(title);
	await sidecar.getByRole('tab', { name: 'Markdown' }).click();
	await expect(sidecar.getByTestId('reader-notes-sidecar-body-markdown')).toHaveValue(
		new RegExp(bodyMarker)
	);
	await expect(sidecar).not.toContainText('Gebet und Antwort');

	// The layout menu controls the independent note column without changing the Reader URL.
	await page.getByTestId('layout-picker').click();
	let toggle = page.getByTestId('reader-notes-sidecar-toggle');
	await expect(toggle).toHaveAttribute('aria-checked', 'true');
	await toggle.click();
	await expect(sidecar).toBeHidden();
	await expect(page).toHaveURL(readerUrl);

	await page.getByTestId('layout-picker').click();
	toggle = page.getByTestId('reader-notes-sidecar-toggle');
	await expect(toggle).toHaveAttribute('aria-checked', 'false');
	await toggle.click();
	await expect(sidecar.getByTestId('reader-notes-sidecar-title')).toHaveValue(title);

	await sidecar.getByRole('button', { name: 'Notizbereich schließen' }).click();
	await expect(sidecar).toBeHidden();
	await page.getByTestId('layout-picker').click();
	await page.getByTestId('reader-notes-sidecar-toggle').click();
	await expect(sidecar.getByTestId('reader-notes-sidecar-title')).toHaveValue(title);

	// On phones the notes workspace is a dedicated peer view rather than a squeezed desktop column.
	await page.setViewportSize({ width: 390, height: 844 });
	const notesView = page.getByTestId('reader-mobile-notes-view');
	const readingView = page.getByTestId('reader-mobile-reading-view');
	await readingView.focus();
	await expect(readingView).toBeFocused();
	await expect(readingView).toHaveAttribute('aria-selected', 'true');
	await readingView.press('ArrowRight');
	await expect(notesView).toBeFocused();
	await expect(notesView).toHaveAttribute('aria-selected', 'true');
	await expect(sidecar).toBeVisible();
	await expect(sidecar.getByTestId('reader-notes-sidecar-title')).toHaveValue(title);

	await notesView.press('Home');
	await expect(readingView).toBeFocused();
	await expect(readingView).toHaveAttribute('aria-selected', 'true');
	await expect(page.getByTestId('flow-reader')).toBeVisible();
	await expect(sidecar).toBeHidden();

	await readingView.press('End');
	await expect(notesView).toBeFocused();
	await expect(notesView).toHaveAttribute('aria-selected', 'true');
	await expect(sidecar).toBeVisible();
});

const SEED_READER = {
	email: 'reader@example.com',
	password: 'seed-reader-password'
};
const SEED_ADMIN = {
	email: 'admin@example.com',
	password: 'seed-admin-password'
};
const SEED_PRIVATE_NOTE_ID = '5eed0000-0000-4000-8000-000000000001';
const SEED_TRANSLATION_NOTE_ID = '5eed0000-0000-4000-8000-000000000003';
const SEED_ADMIN_PUBLISHED_NOTE_ID = '5eed0000-0000-4000-8000-000000000005';
const RUN_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const NORMAL_PRIVATE_NOTE_TITLE = `Private Lesernotiz ${RUN_ID}`;
const MATTHEW_PREVIEW_TEXT =
	'Er hat die Worfschaufel in seiner Hand und wird seine Tenne gründlich reinigen.';

function waitForMatthewChapter(page: import('@playwright/test').Page) {
	return page.waitForResponse(
		(response) => new URL(response.url()).pathname === '/api/reader/bibles/SEEDDE/40/3'
	);
}

async function loginAs(
	page: import('@playwright/test').Page,
	account: { email: string; password: string }
): Promise<void> {
	await page.goto('/login?redirectTo=%2Faccount');
	await page.getByLabel('E-Mail-Adresse').fill(account.email);
	await page.getByRole('button', { name: 'Weiter', exact: true }).click();
	await page.getByLabel('Passwort').fill(account.password);
	await page.getByRole('button', { name: 'Anmelden' }).click();
	await expect(page).toHaveURL(/\/account$/);
}

async function createNoteFromLibrary(page: import('@playwright/test').Page): Promise<string> {
	await page.goto('/notes');
	await page.getByRole('button', { name: 'Neue Notiz', exact: true }).click();
	await expect(page).toHaveURL(/\/notes\/[0-9a-f-]+(?:\?|$)/);
	return new URL(page.url()).pathname.split('/').at(-1)!;
}

async function saveMarkdownDocument(
	page: import('@playwright/test').Page,
	input: { title: string; markdown: string; requestMarker: string }
): Promise<void> {
	await page.getByLabel('Titel').fill(input.title);
	await page.getByRole('tab', { name: 'Markdown' }).click();
	const markdown = page.getByRole('textbox', { name: 'Markdown' });
	await markdown.fill(input.markdown);

	const saved = page.waitForResponse(
		(response) =>
			response.request().method() === 'PATCH' &&
			/\/api\/documents\/[0-9a-f-]+$/.test(response.url()) &&
			(response.request().postData()?.includes(input.requestMarker) ?? false)
	);
	await markdown.press('Control+s');
	expect((await saved).ok()).toBe(true);
	await expect(page.getByTestId('document-editor').locator('.save-status')).toHaveText(
		'Gespeichert'
	);
}

test('the verse menu inserts its translation as a saved quote at the visual note caret', async ({
	page
}) => {
	await loginNewReader(page);
	await page.goto(
		'/Joh3,16?layout=columns-2&tab=1.1:SEEDDE:A:Joh3,16&tab=2.1:SEEDPLAIN:B:Joh3,16&active=1.1&active=2.1&focus=1'
	);
	const verse = page.locator('.flow-column[data-resource-id="SEEDPLAIN"] a.verse-number', {
		hasText: /^16$/
	});
	const action = page.getByRole('menuitem', { name: 'In Notiz einfügen', exact: true });
	const menu = page.getByRole('menu', { name: 'Vers Johannes 3,16', exact: true });
	await verse.click();
	await expect(menu).toBeVisible();
	await expect(action).toHaveCount(0);
	await page.keyboard.press('Escape');

	await page.getByTestId('layout-picker').click();
	await page.getByTestId('reader-notes-sidecar-toggle').click();
	const sidecar = page.getByTestId('reader-notes-sidecar');
	const create = sidecar.getByTestId('reader-notes-sidecar-create');
	await expect(create).toBeVisible();
	await verse.click();
	await expect(menu).toBeVisible();
	await expect(action).toHaveCount(0);
	await page.keyboard.press('Escape');
	await create.click();

	const body = sidecar.getByTestId('reader-notes-sidecar-body');
	await body.click();
	await page.keyboard.insertText('Vorher.Nachher.');
	await body.press('Home');
	for (let offset = 0; offset < 'Vorher.'.length; offset += 1) await body.press('ArrowRight');

	const saved = page.waitForResponse(
		(response) =>
			response.request().method() === 'PATCH' &&
			!!response.request().postData()?.includes('Johannes 3,16 · Schlicht Tab')
	);
	await verse.click();
	await action.click();
	await expect(body).toBeFocused();
	await expect(body.locator('blockquote strong')).toHaveText('Johannes 3,16 · Schlicht Tab');
	await expect(body.locator(':scope > *')).toHaveText([
		'Vorher.',
		/Denn so sehr hat Gott die Welt geliebt.*Johannes 3,16 · Schlicht Tab/s,
		'Nachher.'
	]);
	const response = await saved;
	expect(response.ok()).toBe(true);
	const result = await response.json();
	expect(result.document.bodyMarkdown.trimEnd()).toMatch(
		/^Vorher\.\n\n> Denn so sehr hat Gott die Welt geliebt[\s\S]*\n\nNachher\.$/
	);

	await sidecar.getByRole('button', { name: 'Notizbereich schließen' }).click();
	await expect(sidecar).not.toBeVisible();
	await verse.click();
	await expect(menu).toBeVisible();
	await expect(action).toHaveCount(0);
});

test('a verse inserted on mobile returns to the Markdown note cursor', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await loginNewReader(page);
	const id = await createNoteFromLibrary(page);
	const readerUrl = '/Joh3,16?layout=single&tab=1.1:SEEDPLAIN:A:Joh3,16&active=1.1&focus=1';
	await page.goto(`/notes/${id}?returnTo=${encodeURIComponent(readerUrl)}`);
	await page.getByRole('button', { name: 'Im Arbeitsbereich öffnen', exact: true }).click();

	const sidecar = page.getByTestId('reader-notes-sidecar');
	await sidecar.getByRole('tab', { name: 'Markdown' }).click();
	const markdown = sidecar.getByTestId('reader-notes-sidecar-body-markdown');
	await markdown.fill('Vorher.Nachher.');
	await markdown.press('Home');
	for (let offset = 0; offset < 'Vorher.'.length; offset += 1) await markdown.press('ArrowRight');
	await page.getByTestId('reader-mobile-reading-view').click();
	await page.locator('.flow-column:visible a.verse-number', { hasText: /^16$/ }).click();
	await page.getByRole('menuitem', { name: 'In Notiz einfügen', exact: true }).click();

	await expect(page.getByTestId('reader-mobile-notes-view')).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await expect(markdown).toBeFocused();
	await expect(markdown).toHaveValue(
		/^Vorher\.\n\n> Denn so sehr hat Gott die Welt geliebt[\s\S]*Johannes 3,16 · Schlicht Tab[\s\S]*\n\nNachher\.$/
	);
	expect(
		await markdown.evaluate((input: HTMLTextAreaElement) => input.value.slice(input.selectionStart))
	).toBe('Nachher.');
	await sidecar.getByRole('tab', { name: 'Visuell' }).click();
	await expect(sidecar.locator('.document-prose blockquote strong')).toHaveText(
		'Johannes 3,16 · Schlicht Tab'
	);
	await expect(sidecar.getByTestId('reader-notes-sidecar-save-status')).toHaveText('Gespeichert');
	const saved = await (await page.request.get(`/api/documents/${id}`)).json();
	expect(saved.document.bodyMarkdown).toContain('> Denn so sehr hat Gott die Welt geliebt');
});

test('private workspaces enforce authentication and owner-scoped not-found responses', async ({
	page
}) => {
	await page.goto('/notes');
	await expect(page).toHaveURL(/\/login\?redirectTo=%2Fnotes$/);

	await loginAs(page, SEED_READER);
	const privateResponse = await page.goto('/notes');
	expect(privateResponse?.headers()['cache-control']).toContain('private');
	expect(privateResponse?.headers()['cache-control']).toContain('no-store');

	const malformed = await page.goto('/notes/not-a-document-id');
	expect(malformed?.status()).toBe(404);
	await expect(page.getByRole('heading', { name: 'Seite nicht gefunden' })).toBeVisible();

	const foreign = await page.goto(`/notes/${SEED_ADMIN_PUBLISHED_NOTE_ID}`);
	expect(foreign?.status()).toBe(404);
	await expect(page.getByText('Dokument nicht gefunden')).toBeVisible();

	const internalForeign = await page.evaluate(async (id) => {
		const response = await fetch(`/api/documents/${id}`);
		return {
			status: response.status,
			cache: response.headers.get('cache-control'),
			body: await response.json()
		};
	}, SEED_ADMIN_PUBLISHED_NOTE_ID);
	expect(internalForeign).toMatchObject({
		status: 404,
		cache: 'private, no-store',
		body: { error: 'notFound' }
	});
});

test('the note library exposes seeded tags, legacy notes and inclusive passage-overlap filters', async ({
	page
}) => {
	await loginAs(page, SEED_READER);
	await page.goto('/notes');

	await expect(page.getByRole('heading', { name: 'Notizen', exact: true })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Gebet und Antwort' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Schöpfung und Ruhe' })).toBeVisible();
	await expect(
		page.getByRole('heading', { name: 'Wortwahl in der Testübersetzung' })
	).toBeVisible();
	await expect(page.getByText('Aus Verskommentar übernommen')).toBeVisible();

	const distribution = page.locator('.book-summary .book-distribution');
	await expect(distribution).toBeVisible();
	const genesis = distribution.locator('a.book').filter({ hasText: '1Mo' });
	await expect(genesis).toHaveAttribute('aria-label', /1Mo: [1-9]\d* Notiz(?:en)?/);
	await genesis.click();
	await expect(page).toHaveURL((url) => url.searchParams.get('book') === '1');
	await expect(page.getByRole('heading', { name: 'Schöpfung und Ruhe' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Gebet und Antwort' })).toHaveCount(0);

	await page.getByRole('link', { name: 'Listenansicht' }).click();
	await expect(page).toHaveURL(
		(url) => url.searchParams.get('book') === '1' && url.searchParams.get('view') === 'list'
	);
	await expect(page.locator('.document-results')).toHaveClass(/list-view/);
	await page.getByRole('link', { name: 'Buchfilter aufheben' }).click();
	await expect(page).toHaveURL(
		(url) => !url.searchParams.has('book') && url.searchParams.get('view') === 'list'
	);
	await page.getByRole('link', { name: 'Kachelansicht' }).click();
	await expect(page.locator('.document-results')).not.toHaveClass(/list-view/);

	await expect(page.getByRole('link', { name: 'Johannes (1)', exact: true })).toHaveCount(0);
	await page.getByRole('searchbox', { name: 'Schlagwörter suchen' }).fill('JOHANNES');
	await expect(page.getByRole('link', { name: /^Bibelstudium \(/ })).toBeVisible();
	await page.getByRole('link', { name: 'Johannes (1)', exact: true }).click();
	await expect(page).toHaveURL(/tag=Bibelstudium%2FJohannes/);
	await expect(page.getByRole('heading', { name: 'Gebet und Antwort' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Geliebt und gesandt' })).toHaveCount(0);
	await expect(page.getByRole('heading', { name: 'Schöpfung und Ruhe' })).toHaveCount(0);

	// The seeded range starts in Genesis 1 and ends in Genesis 2. A point strictly inside its
	// second chapter must still match the inclusive overlap query.
	await page.goto('/notes?passage=1Mo+2%2C1');
	await expect(page.getByRole('heading', { name: 'Schöpfung und Ruhe' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Gebet und Antwort' })).toHaveCount(0);

	await page.goto('/notes?passage=Joh+3%2C16&resource=canonical');
	await expect(page.getByRole('heading', { name: 'Gebet und Antwort' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Wortwahl in der Testübersetzung' })).toHaveCount(
		0
	);

	await page.goto('/notes?passage=Joh+3%2C16&resource=SEEDDE');
	await expect(
		page.getByRole('heading', { name: 'Wortwahl in der Testübersetzung' })
	).toBeVisible();
	// Canonical anchors apply to every translation; choosing one translation adds its specific
	// anchors rather than hiding canon-wide notes.
	await expect(page.getByRole('heading', { name: 'Gebet und Antwort' })).toBeVisible();

	await page.goto(`/notes/${SEED_TRANSLATION_NOTE_ID}`);
	await expect(page.getByText('Nur Testübersetzung', { exact: true })).toBeVisible();
});

test('numbered book references keep their number in notes and sermons after reload', async ({
	page
}) => {
	await loginNewReader(page);
	await page.goto('/notes/import');
	await page.getByLabel('Word-/Markdown-Dateien oder ZIP-Archiv').setInputFiles(
		['note', 'sermon'].map((kind) => ({
			name: `${kind}.md`,
			mimeType: 'text/markdown',
			buffer: Buffer.from(`---\ntitle: Samuel ${kind}\ntype: ${kind}\n---\nSiehe 2. Sam 9,2; 10,1.`)
		}))
	);
	await page.getByRole('button', { name: 'Importvorschau erstellen' }).click();
	await page.getByRole('button', { name: 'Als privates Dokument importieren' }).click();
	await expect(page).toHaveURL('/notes');

	const matches = await (await page.request.get('/api/documents?passage=2Sam9,2')).json();
	expect(matches.documents.map((document: { title: string }) => document.title).sort()).toEqual([
		'Samuel note',
		'Samuel sermon'
	]);
	expect(
		(await (await page.request.get('/api/documents?passage=1Sam9,2')).json()).documents
	).toEqual([]);
	for (const document of matches.documents) {
		await page.goto(`/notes/${document.id}`);
		const editor = page.getByTestId('document-editor');
		const reference = editor.locator('a.bible-reference[data-reference="2Sam9,2"]');
		await expect(reference).toHaveText('2. Sam 9,2');
		await expect(reference).toHaveAttribute('href', '/2Sam9,2');
		await expect(editor.locator('a.bible-reference[data-reference="2Sam10,1"]')).toHaveText('10,1');
		await page.reload();
		await expect(reference).toHaveText('2. Sam 9,2');
		await expect(reference).toHaveAttribute('href', '/2Sam9,2');
	}
	await page.goto('/notes?book=10');
	await expect(page.getByRole('heading', { name: 'Samuel note', exact: true })).toBeVisible();
	await page.goto('/notes?book=9');
	await expect(page.getByRole('heading', { name: 'Samuel note', exact: true })).toHaveCount(0);
});

test('verse shorthand survives import and reload in notes and sermons with exact passage filters', async ({
	page
}) => {
	await loginNewReader(page);
	const references = [
		'Joh 7,12+47',
		'Joh 7,12.47',
		'Joh 7,12f',
		'Joh 7,12ff',
		'Joh 7,12a',
		'Joh 7,12b',
		'Joh 7,12c'
	];
	await page.goto('/notes/import');
	await page.getByLabel('Word-/Markdown-Dateien oder ZIP-Archiv').setInputFiles(
		['note', 'sermon'].map((kind) => ({
			name: `${kind}.md`,
			mimeType: 'text/markdown',
			buffer: Buffer.from(
				`---\ntitle: Kurzstellen ${kind}\ntype: ${kind}\n---\n${references.join('\n\n')}`
			)
		}))
	);
	await page.getByRole('button', { name: 'Importvorschau erstellen' }).click();
	await page.getByRole('button', { name: 'Als privates Dokument importieren' }).click();
	await expect(page).toHaveURL('/notes');

	const matchingDocuments = async (verse: number) => {
		const response = await page.request.get(`/api/documents?passage=Joh7,${verse}`);
		expect(response.ok()).toBe(true);
		return (await response.json()).documents as { id: string; title: string }[];
	};
	const documents = await matchingDocuments(12);
	const titles = ['Kurzstellen note', 'Kurzstellen sermon'];
	expect(documents.map(({ title }) => title).sort()).toEqual(titles);
	for (const verse of [13, 14, 47]) {
		expect((await matchingDocuments(verse)).map(({ title }) => title).sort()).toEqual(titles);
	}
	for (const verse of [11, 15, 46, 48]) expect(await matchingDocuments(verse)).toEqual([]);

	for (const document of documents) {
		await page.goto(`/notes/${document.id}`);
		const editor = page.getByTestId('document-editor');
		for (const reload of [false, true]) {
			if (reload) await page.reload();
			await expect(editor.locator('a[data-reference="Joh7,47"]')).toHaveText(['47', '47']);
			for (const [label, href] of [
				['Joh 7,12f', '/Joh7,12-13'],
				['Joh 7,12ff', '/Joh7,12-14'],
				['Joh 7,12a', '/Joh7,12'],
				['Joh 7,12b', '/Joh7,12'],
				['Joh 7,12c', '/Joh7,12']
			]) {
				await expect(editor.getByRole('link', { name: label, exact: true })).toHaveAttribute(
					'href',
					href
				);
			}
		}
		const detail = await (await page.request.get(`/api/documents/${document.id}`)).json();
		for (const reference of references) expect(detail.document.bodyMarkdown).toContain(reference);
	}
});

test('a private note links inline Bible references and previews real text by hover and focus', async ({
	page
}) => {
	// Opening a reference updates the active workspace. A shared seed account would correctly
	// conflict with other suites that concurrently edit that same named workspace.
	await loginNewReader(page);
	const documentId = await createNoteFromLibrary(page);
	await saveMarkdownDocument(page, {
		title: 'Private Bibelstellen-Vorschau',
		markdown: 'Das Bild aus Mt 3,12 ruft zu einer entschiedenen Antwort.',
		requestMarker: 'Mt 3,12'
	});
	await page.getByRole('tab', { name: 'Visuell' }).click();

	const reference = page.locator(
		'[data-testid="document-editor"] a.bible-reference.verse-ref[data-reference="Mt3,12"]'
	);
	await expect(reference).toHaveText('Mt 3,12');
	await expect(reference).toHaveAttribute('href', '/Mt3,12');

	const responsePromise = waitForMatthewChapter(page);
	await reference.hover();
	const response = await responsePromise;
	expect(response.status()).toBe(200);
	expect(response.headers()['cache-control']).toBe('private, no-store');
	const payload = await response.json();
	expect(payload).toMatchObject({ bible: 'SEEDDE', book: 40, chapter: 3 });
	expect(payload.verses).toEqual(expect.arrayContaining([expect.objectContaining({ verse: 12 })]));
	expect(JSON.stringify(payload.verses)).toContain('Worfschaufel');

	const preview = page.getByTestId('bible-reference-preview');
	await expect(preview).toHaveAttribute('role', 'dialog');
	await expect(preview).toContainText('Matthäus 3,12');
	await expect(preview).toContainText(MATTHEW_PREVIEW_TEXT);
	await expect(preview.getByRole('button', { name: 'Bibeltext einfügen' })).toBeVisible();
	const previewId = await preview.getAttribute('id');
	expect(previewId).toBeTruthy();
	await expect(reference).toHaveAttribute('aria-describedby', previewId!);

	await page.mouse.move(0, 0);
	await expect(preview).toBeHidden();
	await reference.focus();
	await expect(reference).toBeFocused();
	await expect(preview).toContainText(MATTHEW_PREVIEW_TEXT);
	await page.keyboard.press('Tab');
	await expect(preview.getByRole('button', { name: 'Bibeltext einfügen' })).toBeFocused();
	await page.keyboard.press('Shift+Tab');
	await expect(reference).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(preview).toBeHidden();
	await expect(reference).toBeFocused();

	// Runtime decorations must not alter the portable Markdown stored for the private document.
	await page.getByRole('tab', { name: 'Markdown' }).click();
	await expect(page.getByRole('textbox', { name: 'Markdown' })).toHaveValue(/Mt 3,12/);
	await expect(page.getByRole('textbox', { name: 'Markdown' })).not.toHaveValue(/\/Mt3,12/);

	// The non-persisted ProseMirror decoration is still a real link, not a tooltip-only affordance.
	await page.getByRole('tab', { name: 'Visuell' }).click();
	await reference.click();
	await expect(page).toHaveURL(`/notes/${documentId}`);
	const browserTabs = page.context().pages().length;
	const prematureReaderLoads: string[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		// A plain passage GET changes the personal workspace. The popup must first return to
		// the Reader and then apply its guarded action, without racing an implicit preload.
		if (url.pathname === '/Mt3,12/__data.json' && !url.searchParams.has('tab')) {
			prematureReaderLoads.push(request.url());
		}
	});
	const openReference = preview.getByRole('link', { name: 'Bibelstelle öffnen' });
	await openReference.hover();
	await openReference.click();
	await expect(page).toHaveURL((url) => url.pathname === '/Mt3,12');
	await expect(page.locator('[data-verse-key="40:3:12"]').first()).toContainText('Worfschaufel');
	await expect(page.getByTestId('reader-notes-sidecar-editor')).toBeVisible();
	expect(page.context().pages()).toHaveLength(browserTabs);
	expect(prematureReaderLoads).toEqual([]);
});

for (const kind of ['note', 'sermon']) {
	test(`the ${kind} returns to its workspace and opens sidecar references without reloading`, async ({
		page
	}) => {
		await loginNewReader(page);
		await page.goto('/notes/import');
		await page.getByLabel('Word-/Markdown-Dateien oder ZIP-Archiv').setInputFiles({
			name: 'workspace.md',
			mimeType: 'text/markdown',
			buffer: Buffer.from(`---\ntitle: Workspace ${kind}\ntype: ${kind}\n---\nMt 3,12 und Joh 3,16`)
		});
		await page.getByRole('button', { name: 'Importvorschau erstellen' }).click();
		await page.getByRole('button', { name: 'Als privates Dokument importieren' }).click();
		await expect(page).toHaveURL(/\/notes\/[0-9a-f-]+$/);
		const documentId = new URL(page.url()).pathname.split('/').at(-1)!;
		const readerUrl =
			'/Joh3,16?layout=columns-2&tab=1.1:SEEDDE:A:Joh3,16&tab=2.1:SEEDPLAIN:B:Joh3,16&active=1.1&active=2.1&focus=2';
		await page.goto(`/notes/${documentId}?returnTo=${encodeURIComponent(readerUrl)}`);
		await page.getByRole('button', { name: 'Im Arbeitsbereich öffnen', exact: true }).click();
		const sidecar = page.getByTestId('reader-notes-sidecar');
		await expect(sidecar.getByTestId('reader-notes-sidecar-title')).toHaveValue(
			`Workspace ${kind}`
		);
		const columns = page.locator('.flow-column');
		await expect(columns).toHaveCount(2);
		await expect(columns.nth(1).locator('[data-verse-key="43:3:16"]')).toBeVisible();
		await columns.nth(1).evaluate((node) => node.setAttribute('data-preserved', 'yes'));
		await sidecar
			.getByTestId('document-editor')
			.evaluate((node) => node.setAttribute('data-preserved', 'yes'));
		const navigations: string[] = [];
		page.on('request', (request) => {
			if (request.isNavigationRequest() && request.resourceType() === 'document')
				navigations.push(request.url());
		});
		const tabCount = page.context().pages().length;
		await sidecar.getByTestId('reader-notes-sidecar-title').fill(`Gespeichert ${kind}`);
		await sidecar.locator('a.bible-reference[data-reference="Mt3,12"]').hover();
		await page
			.getByTestId('bible-reference-preview')
			.getByRole('link', { name: 'Bibelstelle öffnen' })
			.click();
		await expect(page).toHaveURL((url) => url.pathname === '/Mt3,12');
		await expect(columns.first().locator('[data-verse-key="40:3:12"]')).toBeVisible();
		await expect(columns.nth(1)).toHaveAttribute('data-preserved', 'yes');
		await expect(columns.nth(1).locator('[data-verse-key="43:3:16"]')).toBeVisible();
		await expect(sidecar.getByTestId('document-editor')).toHaveAttribute('data-preserved', 'yes');
		expect(navigations).toEqual([]);
		expect(page.context().pages()).toHaveLength(tabCount);
		expect(
			(await (await page.request.get(`/api/documents/${documentId}`)).json()).document.title
		).toBe(`Gespeichert ${kind}`);
		await page.reload();
		await expect(sidecar.getByTestId('reader-notes-sidecar-title')).toHaveValue(
			`Gespeichert ${kind}`
		);
		expect(page.url()).not.toContain(documentId);
		expect(await page.evaluate((id) => JSON.stringify(localStorage).includes(id), documentId)).toBe(
			false
		);

		await sidecar.getByRole('link', { name: 'Im vollständigen Notiz-Editor öffnen' }).click();
		await expect(page.getByTestId('document-workspace')).toBeVisible();
		await page.getByRole('link', { name: 'Zurück zum Bibeltext', exact: true }).click();
		await expect(sidecar.getByTestId('reader-notes-sidecar-title')).toHaveValue(
			`Gespeichert ${kind}`
		);
		await sidecar.getByRole('button', { name: /^Notizen für .* anzeigen$/ }).click();
		await page.reload();
		await expect(sidecar.getByTestId('reader-notes-sidecar-context')).toBeVisible();
		await expect(sidecar.getByTestId('reader-notes-sidecar-editor')).toHaveCount(0);
	});
}

test('a document reference adds a group A Bible when the workspace has no visible Bible', async ({
	page
}) => {
	await loginAs(page, SEED_READER);
	const readerUrl = '/Joh3,16?layout=single&tab=1.1:SEEDCOMMENTARY:B:Joh3,16&active=1.1&focus=1.1';
	await page.goto(`/notes/${SEED_PRIVATE_NOTE_ID}?returnTo=${encodeURIComponent(readerUrl)}`);
	await page.getByRole('button', { name: 'Im Arbeitsbereich öffnen', exact: true }).click();
	const sidecar = page.getByTestId('reader-notes-sidecar');
	await expect(page.locator('.flow-column[data-resource-id="SEEDCOMMENTARY"]')).toBeVisible();
	await sidecar.locator('a.bible-reference[data-reference="Mt3,12"]').hover();
	await page
		.getByTestId('bible-reference-preview')
		.getByRole('link', { name: 'Bibelstelle öffnen' })
		.click();
	await expect(page).toHaveURL((url) => url.pathname === '/Mt3,12');
	await expect(page.locator('.flow-column [data-verse-key="40:3:12"]').first()).toBeVisible();
	const tabs = new URL(page.url()).searchParams.getAll('tab');
	expect(tabs).toContain('1.1:SEEDCOMMENTARY:B:Joh3,16');
	expect(tabs.some((tab) => /^1\.2:SEEDDE:A:Mt3,12$/.test(tab))).toBe(true);
	await expect(sidecar.getByTestId('reader-notes-sidecar-editor')).toBeVisible();
});

test('restoring a sidecar never grants access to a foreign document', async ({ page }) => {
	await loginNewReader(page);
	const ownId = await createNoteFromLibrary(page);
	const { document } = await (await page.request.get(`/api/documents/${ownId}`)).json();
	await page.evaluate(
		({ userId, documentId }) => {
			sessionStorage.setItem(
				'reader-notes-sidecar-document',
				JSON.stringify({ userId, documentId })
			);
			localStorage.setItem('reader-notes-sidecar-open', '1');
		},
		{ userId: document.userId, documentId: SEED_PRIVATE_NOTE_ID }
	);
	await page.goto('/Joh1');
	const sidecar = page.getByTestId('reader-notes-sidecar');
	await expect(sidecar.getByRole('alert')).toContainText('keinen Zugriff');
	await expect(sidecar.getByTestId('reader-notes-sidecar-editor')).toHaveCount(0);
	expect(
		await page.evaluate(() => sessionStorage.getItem('reader-notes-sidecar-document'))
	).toBeNull();
	await sidecar.getByRole('button', { name: 'Notizübersicht öffnen' }).click();
	await expect(sidecar.getByTestId('reader-notes-sidecar-context')).toBeVisible();
});

test('imported Bible links preview and contextual link actions preserve formatting through reload', async ({
	page,
	context
}) => {
	await loginAs(page, SEED_READER);
	await page.goto('/notes/import');
	await page.getByLabel('Word-/Markdown-Dateien oder ZIP-Archiv').setInputFiles({
		name: 'bibel-links.md',
		mimeType: 'text/markdown',
		buffer: Buffer.from(
			'[Matthäus 3,12](http://strongs.de/mt3,12) und [Web](https://example.com/)\n\nFormatierung\n'
		)
	});
	await page.getByRole('button', { name: 'Importvorschau erstellen' }).click();
	const preview = page.getByTestId('import-preview');
	await expect(preview.getByRole('link', { name: 'Matthäus 3,12' })).toHaveAttribute(
		'href',
		'/Mt3,12'
	);
	await preview.getByRole('button', { name: 'Als privates Dokument importieren' }).click();
	const url = page.url();
	const prose = page.locator('.document-prose');
	const bible = prose.locator('.verse-ref');
	await bible.hover();
	await expect(page.getByTestId('bible-reference-preview')).toContainText(MATTHEW_PREVIEW_TEXT);
	await page.keyboard.press('Escape');
	await bible.click();
	await expect(page).toHaveURL(url);
	const web = prose.locator('a[href^="https://example.com/"]');
	await expect(web).toHaveCSS('text-decoration-line', 'underline');
	await expect(web.locator('[title]')).toHaveAttribute('title', 'https://example.com/');
	await web.click();
	await expect(page).toHaveURL(url);
	await page.keyboard.type('X');
	await expect(web).toContainText('X');
	await page
		.getByRole('toolbar', { name: 'Text formatieren', exact: true })
		.getByRole('button', { name: 'Link bearbeiten', exact: true })
		.click();
	await expect(page.getByLabel('Linkziel')).toHaveValue('https://example.com/');
	await page.getByLabel('Linkziel').fill('https://example.com/edited');
	await page.getByRole('button', { name: 'Übernehmen', exact: true }).click();
	await expect(web).toHaveAttribute('href', 'https://example.com/edited');
	await context.route('https://example.com/**', (route) =>
		route.fulfill({ body: 'Externes Linkziel' })
	);
	const opened = page.waitForEvent('popup');
	await page
		.getByRole('toolbar', { name: 'Text formatieren', exact: true })
		.getByRole('button', { name: 'Link bearbeiten', exact: true })
		.click();
	await page.getByRole('link', { name: 'Link öffnen', exact: true }).click();
	const external = await opened;
	await expect(external).toHaveURL('https://example.com/edited');
	await external.close();
	await page.getByRole('button', { name: 'Abbrechen', exact: true }).click();
	await prose.getByText('Formatierung', { exact: true }).click();
	// ProseMirror observes the browser's selection asynchronously. Wait for the toolbar to reflect
	// leaving the link before selectOption dispatches its synthetic formatting change.
	await expect(
		page
			.getByRole('toolbar', { name: 'Text formatieren', exact: true })
			.getByRole('button', { name: 'Link bearbeiten', exact: true })
	).not.toHaveClass(/\bactive\b/);
	await page.getByLabel('Überschrift', { exact: true }).selectOption('6');
	await expect(prose.locator('h6')).toHaveText('Formatierung');
	await prose.locator('h6').selectText();
	await page
		.getByRole('toolbar', { name: 'Auswahl formatieren' })
		.getByRole('button', { name: 'Unterstreichen', exact: true })
		.click();
	await page
		.getByRole('toolbar', { name: 'Auswahl formatieren' })
		.getByRole('button', { name: 'Hervorheben', exact: true })
		.click();
	await expect(prose.locator('h6 u')).toHaveText('Formatierung');
	await expect(prose.locator('h6 mark')).toHaveText('Formatierung');
	await page.getByRole('tab', { name: 'Markdown' }).click();
	await expect(page.getByRole('textbox', { name: 'Markdown' })).toHaveValue(
		/###### .*<u>.*<mark>|###### .*<mark>.*<u>/
	);
	await page.getByRole('textbox', { name: 'Markdown' }).press('Control+s');
	await expect(page.getByTestId('document-editor').locator('.save-status')).toHaveText(
		'Gespeichert'
	);
	await page.reload();
	await expect(prose.locator('h6 u')).toHaveText('Formatierung');
	await expect(prose.locator('h6 mark')).toHaveText('Formatierung');
});

test('import preview names each invalid file and explains an oversized selection', async ({
	page
}) => {
	await loginAs(page, SEED_READER);
	await page.goto('/notes/import');
	await page.getByLabel('Word-/Markdown-Dateien oder ZIP-Archiv').setInputFiles([
		{ name: 'gut.md', mimeType: 'text/markdown', buffer: Buffer.from('Gültig') },
		{
			name: 'defekt.md',
			mimeType: 'text/markdown',
			buffer: Buffer.from('---\ntitle: [offen\n---\nText')
		},
		{
			name: 'kaputt.md',
			mimeType: 'text/markdown',
			buffer: Buffer.from('---\ntitle: [offen\n---\nText')
		}
	]);
	await page.getByRole('button', { name: 'Importvorschau erstellen' }).click();
	await expect(page.getByRole('alert')).toContainText('defekt.md');
	await expect(page.getByRole('alert')).toContainText('kaputt.md');
	await expect(page.getByRole('alert')).not.toContainText('gut.md');
	await page.getByLabel('Word-/Markdown-Dateien oder ZIP-Archiv').setInputFiles(
		Array.from({ length: 101 }, (_, index) => ({
			name: `${index}.md`,
			mimeType: 'text/markdown',
			buffer: Buffer.from('Text')
		}))
	);
	await page.getByRole('button', { name: 'Importvorschau erstellen' }).click();
	await expect(page.getByRole('alert')).toContainText('101 Dateien');
	await expect(page.getByRole('alert')).toContainText('höchstens 100');
});

test('a published note exposes inline references to keyboard users with public previews', async ({
	page
}) => {
	await page.goto('/notes/published/demo-gnade-die-traegt');

	const publishedNote = page.getByTestId('published-note');
	const reference = publishedNote.locator('a.bible-reference.verse-ref[data-reference="Mt3,12"]');
	await expect(reference).toHaveText('Mt 3,12');
	await expect(reference).toHaveAttribute('href', '/Mt3,12');

	const responsePromise = waitForMatthewChapter(page);
	await publishedNote.locator('a.publication-chip').first().focus();
	await page.keyboard.press('Tab');
	await expect(reference).toBeFocused();
	const response = await responsePromise;
	expect(response.status()).toBe(200);
	expect(response.headers()['cache-control']).toBe('private, no-store');
	const payload = await response.json();
	expect(payload).toMatchObject({ bible: 'SEEDDE', book: 40, chapter: 3 });
	expect(payload.verses).toEqual(expect.arrayContaining([expect.objectContaining({ verse: 12 })]));
	expect(JSON.stringify(payload.verses)).toContain('Worfschaufel');

	const preview = page.getByRole('tooltip');
	await expect(preview).toContainText('Matthäus 3,12');
	await expect(preview).toContainText(MATTHEW_PREVIEW_TEXT);
	await page.keyboard.press('Escape');
	await expect(preview).toBeHidden();
	await expect(reference).toBeFocused();

	await publishedNote.locator('a.publication-chip').first().focus();
	await reference.hover();
	await expect(preview).toContainText(MATTHEW_PREVIEW_TEXT);
	await page.mouse.move(0, 0);
	await expect(preview).toBeHidden();
});

test('a note autosaves, switches Markdown modes, adds cross-chapter anchors and exports YAML', async ({
	page
}) => {
	test.slow();
	await loginAs(page, SEED_READER);
	const id = await createNoteFromLibrary(page);
	const title = `Rundreise-Notiz ${RUN_ID}`;
	const bodyMarker = `roundtrip-${RUN_ID}`;
	const markdown = `## Beobachtung\n\nEin **wichtiger** Gedanke mit Marker \`${bodyMarker}\`.\n`;
	const nestedTagLeaf = `Rundreise-${RUN_ID}`;
	const nestedTagPath = `E2E/${nestedTagLeaf}`;

	await saveMarkdownDocument(page, { title, markdown, requestMarker: bodyMarker });

	// Ctrl/Cmd+M is the documented keyboard path between portable Markdown and the visual editor.
	await page.getByRole('textbox', { name: 'Markdown' }).press('Control+m');
	await expect(page.getByRole('tab', { name: 'Visuell' })).toHaveAttribute('aria-selected', 'true');
	const visualEditor = page.getByRole('textbox', { name: 'Schreibe deine Gedanken …' });
	await expect(visualEditor.getByRole('heading', { name: 'Beobachtung' })).toBeVisible();
	await expect(visualEditor.locator('strong')).toHaveText('wichtiger');

	await visualEditor.press('Control+End');
	await visualEditor.press('Enter');
	await visualEditor.pressSequentially('/bibel Mt 3,12');
	const quotationResponse = waitForMatthewChapter(page);
	await visualEditor.press('Enter');
	expect((await quotationResponse).ok()).toBe(true);
	await expect(visualEditor.locator('blockquote')).toContainText(MATTHEW_PREVIEW_TEXT);
	await expect(visualEditor.locator('blockquote')).toContainText('Matthäus 3,12');

	await visualEditor.press('Control+m');
	await expect(page.getByRole('textbox', { name: 'Markdown' })).toHaveValue(
		new RegExp(`${bodyMarker}[\\s\\S]*Worfschaufel[\\s\\S]*Matthäus 3,12`)
	);

	const tags = page.getByPlaceholder('Theologie/Gnade, Ausarbeitung/Entwurf');
	await tags.fill(nestedTagPath);
	const tagsSaved = page.waitForResponse(
		(response) => response.request().method() === 'POST' && response.url().includes('?/syncTags')
	);
	await page.getByRole('button', { name: 'Schlagwörter speichern' }).click();
	expect((await tagsSaved).ok()).toBe(true);
	await page.waitForLoadState('networkidle');
	await expect(tags).toHaveValue(nestedTagPath);

	await page.getByPlaceholder(/z\. B\. Joh 3,16-18/).fill('1Mo 1,3-2,2');
	await page.getByLabel('Übersetzungsbezug').selectOption('');
	const canonicalPassageSaved = page.waitForResponse(
		(response) => response.request().method() === 'POST' && response.url().includes('?/addPassage')
	);
	await page.getByRole('button', { name: 'Bibelstelle hinzufügen' }).click();
	expect((await canonicalPassageSaved).ok()).toBe(true);
	const canonicalPassage = page.getByRole('listitem').filter({ hasText: '1Mo 1,3-2,2' });
	await expect(canonicalPassage.getByRole('link', { name: '1Mo 1,3-2,2' })).toBeVisible();
	await expect(canonicalPassage.getByText('Für alle Übersetzungen', { exact: true })).toBeVisible();

	await page.getByPlaceholder(/z\. B\. Joh 3,16-18/).fill('Joh 3,16-17');
	await page.getByLabel('Übersetzungsbezug').selectOption('SEEDDE');
	const translatedPassageSaved = page.waitForResponse(
		(response) => response.request().method() === 'POST' && response.url().includes('?/addPassage')
	);
	await page.getByRole('button', { name: 'Bibelstelle hinzufügen' }).click();
	expect((await translatedPassageSaved).ok()).toBe(true);
	await expect(page.getByRole('link', { name: 'Joh 3,16-17' })).toBeVisible();
	await expect(page.getByText('Nur Testübersetzung', { exact: true })).toBeVisible();

	await page.locator('.export-menu > summary').click();
	const downloadPromise = page.waitForEvent('download');
	await page.locator('.export-menu').getByRole('link', { name: 'Markdown', exact: true }).click();
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toMatch(/\.md$/);
	const downloadPath = await download.path();
	expect(downloadPath).not.toBeNull();
	const exported = await readFile(downloadPath!, 'utf8');
	expect(exported).toContain(`title: ${title}`);
	expect(exported).toContain('type: note');
	expect(exported).toContain('reference: 1Mo 1,3-2,2');
	expect(exported).toContain('reference: Joh 3,16-17');
	expect(exported).toContain('resource: SEEDDE');
	expect(exported).toContain(nestedTagPath);
	expect(exported).toContain(bodyMarker);
	expect(exported).not.toContain(id);
	expect(exported).not.toContain(SEED_READER.email);

	await page.reload();
	await expect(page.getByLabel('Titel')).toHaveValue(title);
	await page.getByRole('tab', { name: 'Markdown' }).click();
	await expect(page.getByRole('textbox', { name: 'Markdown' })).toHaveValue(
		new RegExp(`${bodyMarker}[\\s\\S]*Worfschaufel[\\s\\S]*Matthäus 3,12`)
	);

	await page.goto('/notes');
	await page.getByRole('searchbox', { name: 'Schlagwörter suchen' }).fill(nestedTagLeaf);
	await page
		.getByRole('navigation', { name: 'Schlagwörter' })
		.getByRole('link', { name: new RegExp(`^${nestedTagLeaf} \\(1\\)$`) })
		.click();
	await expect(page).toHaveURL((url) => url.searchParams.get('tag') === nestedTagPath);
	await expect(page.getByRole('heading', { name: title })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Gebet und Antwort' })).toHaveCount(0);
});

test('Obsidian import previews without writes and confirms only a sanitised private document', async ({
	page
}) => {
	test.slow();
	await loginAs(page, SEED_READER);
	const title = `Sicherer Obsidian-Import ${RUN_ID}`;
	const source = `---
title: ${title}
type: note
tags:
  - E2E/Import
passages:
  - reference: Joh 3,16-17
    resource: SEEDDE
visibility: public
ownerId: forged-owner
---
# Importierter Inhalt

Ein Link zu [[Gebet und Antwort|einer anderen Notiz]].

![[geheimes-bild.png]]

<script>globalThis.__unsafeImport = true</script>
`;

	await page.goto('/notes/import');
	await page.getByLabel('Word-/Markdown-Dateien oder ZIP-Archiv').setInputFiles({
		name: `obsidian-${RUN_ID}.md`,
		mimeType: 'text/markdown',
		buffer: Buffer.from(source)
	});
	await page.getByRole('button', { name: 'Importvorschau erstellen' }).click();

	const preview = page.getByTestId('import-preview');
	await expect(preview).toBeVisible();
	await expect(preview.getByRole('heading', { name: title })).toBeVisible();
	await expect(preview).toContainText('Privat');
	await expect(preview).toContainText(
		'Importe können weder Eigentum noch Veröffentlichungsstatus setzen'
	);
	await expect(preview).toContainText('Eine Obsidian-Einbettung wurde beim Import entfernt.');
	await expect(preview.locator('script, img')).toHaveCount(0);
	await expect(preview.getByRole('link', { name: 'einer anderen Notiz' })).toHaveAttribute(
		'href',
		/Gebet%20und%20Antwort/
	);

	const beforeConfirm = await page.evaluate(async (query) => {
		const response = await fetch(`/api/v1/documents?q=${encodeURIComponent(query)}`);
		return (await response.json()).documents as Array<{ id: string }>;
	}, title);
	expect(beforeConfirm).toEqual([]);

	await page.getByRole('button', { name: 'Als privates Dokument importieren' }).click();
	await expect(page).toHaveURL(/\/notes\/[0-9a-f-]+$/);
	const id = new URL(page.url()).pathname.split('/').at(-1)!;
	await expect(page.getByLabel('Titel')).toHaveValue(title);
	await expect(page.getByText('Aus Obsidian importiert')).toBeVisible();
	await expect(page.getByText('Nur Testübersetzung', { exact: true })).toBeVisible();

	const imported = await page.evaluate(async (documentId) => {
		const response = await fetch(`/api/v1/documents/${documentId}`);
		return {
			status: response.status,
			cache: response.headers.get('cache-control'),
			body: await response.json()
		};
	}, id);
	expect(imported.status).toBe(200);
	expect(imported.cache).toBe('private, no-store');
	expect(imported.body).toMatchObject({
		kind: 'note',
		visibility: 'private',
		source: 'obsidian',
		tags: ['E2E/Import'],
		passages: [
			{
				resourceId: 'SEEDDE',
				start: { book: 43, chapter: 3, verse: 16 },
				end: { book: 43, chapter: 3, verse: 17 }
			}
		]
	});
	expect(imported.body.bodyHtml).not.toContain('<script');
	expect(imported.body.bodyMarkdown).not.toContain('geheimes-bild.png');
});

test('Obsidian import accepts multiple Markdown files and safe ZIP archives', async ({ page }) => {
	test.slow();
	await loginAs(page, SEED_READER);
	const firstTitle = `Mehrfachimport Eins ${RUN_ID}`;
	const secondTitle = `Mehrfachimport Zwei ${RUN_ID}`;
	await page.goto('/notes/import');
	const brokenFilename = `defekt-${RUN_ID}.md`;
	await page.getByLabel('Word-/Markdown-Dateien oder ZIP-Archiv').setInputFiles([
		{
			name: `gueltig-${RUN_ID}.md`,
			mimeType: 'text/markdown',
			buffer: Buffer.from('# Gültig\n')
		},
		{
			name: brokenFilename,
			mimeType: 'text/markdown',
			buffer: Buffer.from('---\ntitle: [ungueltig\n---\nText\n')
		}
	]);
	await page.getByRole('button', { name: 'Importvorschau erstellen' }).click();
	await expect(page.getByRole('alert')).toContainText(brokenFilename);

	await page.getByLabel('Word-/Markdown-Dateien oder ZIP-Archiv').setInputFiles([
		{
			name: `multi-one-${RUN_ID}.md`,
			mimeType: 'text/markdown',
			buffer: Buffer.from(`---\ntitle: ${firstTitle}\n---\nErster Inhalt\n`)
		},
		{
			name: `multi-two-${RUN_ID}.md`,
			mimeType: 'text/markdown',
			buffer: Buffer.from(`---\ntitle: ${secondTitle}\n---\nZweiter Inhalt\n`)
		}
	]);
	await page.getByRole('button', { name: 'Importvorschau erstellen' }).click();
	const multiPreview = page.getByTestId('import-preview');
	await expect(multiPreview).toContainText('2 Dokumente in der Vorschau');
	await expect(multiPreview.getByRole('heading', { name: firstTitle })).toBeVisible();
	await expect(multiPreview.getByRole('heading', { name: secondTitle })).toBeVisible();
	await multiPreview.getByRole('button', { name: 'Als privates Dokument importieren' }).click();
	await expect(page).toHaveURL('/notes');
	await expect(page.getByRole('heading', { name: firstTitle })).toBeVisible();
	await expect(page.getByRole('heading', { name: secondTitle })).toBeVisible();

	const zipTitle = `ZIP-Import ${RUN_ID}`;
	const archive = zipSync({
		[`Notizen/${RUN_ID}.md`]: strToU8(
			`---\ntitle: ${zipTitle}\ntags: [E2E/ZIP]\n---\nSicher aus ZIP importiert.\n`
		),
		'Anlagen/ignoriert.txt': strToU8('Kein Dokument')
	});
	await page.goto('/notes/import');
	await page.getByLabel('Word-/Markdown-Dateien oder ZIP-Archiv').setInputFiles({
		name: `obsidian-${RUN_ID}.zip`,
		mimeType: 'application/zip',
		buffer: Buffer.from(archive)
	});
	await page.getByRole('button', { name: 'Importvorschau erstellen' }).click();
	const zipPreview = page.getByTestId('import-preview');
	await expect(zipPreview).toContainText('Ein Dokument in der Vorschau');
	await expect(zipPreview.getByRole('heading', { name: zipTitle })).toBeVisible();
	await zipPreview.getByRole('button', { name: 'Als privates Dokument importieren' }).click();
	await expect(page).toHaveURL(/\/notes\/[0-9a-f-]+$/);
	await expect(page.getByLabel('Titel')).toHaveValue(zipTitle);
	await expect(page.getByLabel('Schlagwörter')).toHaveValue('E2E/ZIP');
});

test('the sermon manager creates from its template and persists workflow metadata', async ({
	page
}) => {
	await loginAs(page, SEED_READER);
	const title = `Vorbereitungsablauf ${RUN_ID}`;
	await page.goto('/sermons');
	await expect(page.getByRole('heading', { name: 'Geliebt und gesandt' })).toBeVisible();

	await page.getByLabel('Titel').fill(title);
	await page.getByRole('textbox', { name: 'Bibelstelle', exact: true }).fill('Joh 3,16-17');
	await page.getByLabel('Reihe', { exact: true }).fill('E2E-Reihe');
	await page.getByLabel('Geplanter Termin').fill('24.12.2026');
	await page.getByLabel('Format', { exact: true }).selectOption('home-group');
	await page.getByRole('button', { name: 'Erstellen' }).click();
	await expect(page).toHaveURL(/\/notes\/[0-9a-f-]+\?returnTo=%2Fsermons$/);
	await expect(page.getByRole('link', { name: 'Zur Vorbereitung' })).toHaveAttribute(
		'href',
		'/sermons'
	);

	await page.getByRole('tab', { name: 'Markdown' }).click();
	const markdown = page.getByRole('textbox', { name: 'Markdown' });
	await expect(markdown).toHaveValue(/## Bibeltext/);
	await expect(markdown).toHaveValue(/## Kerngedanke/);
	await expect(markdown).toHaveValue(/## Gliederung/);
	await expect(page.getByRole('link', { name: 'Joh 3,16-17' })).toBeVisible();

	const workflow = page.getByTestId('sermon-workflow');
	await expect(workflow.getByLabel('Format', { exact: true })).toHaveValue('home-group');
	await workflow.getByLabel('Format', { exact: true }).selectOption('bible-study');
	await workflow.getByLabel('Arbeitsstand').selectOption('research');
	await workflow.getByLabel('Geplanter Termin').fill('03.01.2027');
	await workflow.getByLabel('Reihe').fill('E2E-Reihe aktualisiert');
	const saved = page.waitForResponse(
		(response) =>
			response.request().method() === 'PATCH' &&
			(response.request().postData()?.includes('"sermonStatus":"research"') ?? false)
	);
	await workflow.getByRole('button', { name: 'Arbeitsstand speichern' }).click();
	expect((await saved).ok()).toBe(true);
	await expect(workflow.getByRole('status')).toHaveText('Gespeichert');

	await page.reload();
	await expect(workflow.getByLabel('Arbeitsstand')).toHaveValue('research');
	await expect(workflow.getByLabel('Format', { exact: true })).toHaveValue('bible-study');
	await expect(workflow.getByLabel('Geplanter Termin')).toHaveValue('03.01.2027');
	await expect(workflow.getByLabel('Reihe')).toHaveValue('E2E-Reihe aktualisiert');

	const id = new URL(page.url()).pathname.split('/').at(-1);
	const { document } = await (await page.request.get(`/api/documents/${id}`)).json();
	const invalid = await page.request.patch(`/api/documents/${id}`, {
		data: {
			revision: document.revision,
			title: document.title,
			markdown: document.bodyMarkdown,
			sermonFormat: 'unsupported'
		}
	});
	expect(invalid.status()).toBe(400);
	const exported = await page.request.get(`/notes/${id}/export.md`);
	expect(await exported.text()).toContain('format: bible-study');
	await page.goto('/sermons?status=research');
	await expect(page.getByRole('heading', { name: title })).toBeVisible();
});

test('the sermon board sorts planned dates and combines format, series and year filters', async ({
	page
}) => {
	await loginNewReader(page);
	const olderTitle = `Ausarbeitung 2025 ${RUN_ID}`;
	const newerTitle = `Ausarbeitung 2026 ${RUN_ID}`;
	const olderSeries = `Alte Reihe ${RUN_ID}`;
	const newerSeries = `Neue Reihe ${RUN_ID}`;

	async function createSermon(
		title: string,
		date: string,
		series: string,
		format = 'sermon'
	): Promise<void> {
		await page.goto('/sermons');
		const create = page.locator('[data-tour-target="sermon-create"]');
		await create.getByLabel('Titel').fill(title);
		await create.getByLabel('Geplanter Termin').fill(date);
		await create.getByLabel('Reihe').fill(series);
		await create.getByLabel('Format', { exact: true }).selectOption(format);
		await create.getByRole('button', { name: 'Erstellen' }).click();
		await expect(page).toHaveURL(/\/notes\/[0-9a-f-]+\?returnTo=%2Fsermons$/);
	}

	await createSermon(olderTitle, '02.01.2025', olderSeries);
	await createSermon(newerTitle, '03.02.2026', newerSeries, 'home-group');
	await page.goto('/sermons');

	const ideaColumn = page.getByRole('group', { name: 'Idee' });
	const cards = ideaColumn.getByTestId('sermon-card');
	await expect(cards).toHaveCount(2);
	await expect(cards.nth(0)).toContainText(newerTitle);
	await expect(cards.nth(1)).toContainText(olderTitle);

	let filters = page.getByRole('form', { name: 'Ausarbeitungen filtern' });
	const searchField = filters.getByRole('searchbox', { name: 'Dokumente durchsuchen' });
	const searchIcon = filters.locator('label.relative svg');
	const [fieldBox, iconBox, paddingLeft] = await Promise.all([
		searchField.boundingBox(),
		searchIcon.boundingBox(),
		searchField.evaluate((element) => Number.parseFloat(getComputedStyle(element).paddingLeft))
	]);
	expect(fieldBox).not.toBeNull();
	expect(iconBox).not.toBeNull();
	expect(iconBox!.x + iconBox!.width).toBeLessThan(fieldBox!.x + paddingLeft);

	await filters.getByLabel('Nach Reihe filtern').selectOption(newerSeries);
	await filters.getByRole('button', { name: 'Filtern' }).click();
	await expect(page).toHaveURL((url) => url.searchParams.get('series') === newerSeries);
	await expect(page.getByRole('heading', { name: newerTitle })).toBeVisible();
	await expect(page.getByRole('heading', { name: olderTitle })).toHaveCount(0);

	filters = page.getByRole('form', { name: 'Ausarbeitungen filtern' });
	await filters.getByLabel('Nach Reihe filtern').selectOption('');
	await filters.getByLabel('Nach Jahr filtern').selectOption('2025');
	await filters.getByRole('button', { name: 'Filtern' }).click();
	await expect(page).toHaveURL((url) => url.searchParams.get('year') === '2025');
	await expect(page.getByRole('heading', { name: olderTitle })).toBeVisible();
	await expect(page.getByRole('heading', { name: newerTitle })).toHaveCount(0);

	await filters.getByLabel('Nach Format filtern').selectOption('home-group');
	await filters.getByRole('button', { name: 'Filtern' }).click();
	await expect(page).toHaveURL(
		(url) =>
			url.searchParams.get('format') === 'home-group' && url.searchParams.get('year') === '2025'
	);
	await expect(page.getByTestId('sermon-card')).toHaveCount(0);
	await filters.getByLabel('Nach Jahr filtern').selectOption('2026');
	await filters.getByLabel('Nach Reihe filtern').selectOption(newerSeries);
	await filters.getByRole('searchbox').fill('2026');
	await filters.getByRole('button', { name: 'Filtern' }).click();
	await expect(cards).toHaveCount(1);
	await expect(cards.first()).toContainText(newerTitle);
	await page.reload();
	await expect(filters.getByLabel('Nach Format filtern')).toHaveValue('home-group');
	await expect(filters.getByLabel('Nach Format filtern').getByRole('option')).toHaveCount(7);
	const statuses = page.getByRole('navigation', { name: 'Arbeitsstand', exact: true });
	await statuses.getByRole('link', { name: 'Recherche', exact: true }).click();
	await expect(page).toHaveURL(
		(url) =>
			url.searchParams.get('format') === 'home-group' &&
			url.searchParams.get('status') === 'research'
	);
	await expect(page.getByTestId('sermon-card')).toHaveCount(0);
	await statuses.getByRole('link', { name: 'Alle', exact: true }).click();
	await expect(cards).toHaveCount(1);
	await expect(filters.getByLabel('Nach Format filtern')).toHaveValue('home-group');
	await filters.getByLabel('Nach Format filtern').selectOption('bible-study');
	await filters.getByRole('button', { name: 'Filtern' }).click();
	await expect(page.getByTestId('sermon-card')).toHaveCount(0);
	await page.goto('/sermons?format=unsupported');
	await expect(filters.getByLabel('Nach Format filtern')).toHaveValue('');
	await expect(cards).toHaveCount(2);
	await page.setViewportSize({ width: 375, height: 812 });
	await expect(filters.getByLabel('Nach Format filtern')).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('custom sermon templates, delivery history, rich exports and board movement work together', async ({
	page
}) => {
	test.slow();
	await loginAs(page, SEED_READER);
	const templateName = `E2E-Vorlage ${RUN_ID}`;
	const templateMarker = `eigene-vorlage-${RUN_ID}`;
	await page.goto('/sermons/templates');
	const createTemplate = page
		.getByTestId('sermon-templates')
		.locator('[data-tour-target="sermon-template-create"]');
	await createTemplate.getByLabel('Name der Vorlage').fill(templateName);
	await createTemplate
		.getByLabel('Vorlagentext (Markdown)')
		.fill(`## Eigener Aufbau\n\n${templateMarker}\n`);
	await createTemplate.getByRole('button', { name: 'Vorlage erstellen' }).click();
	await expect(page.getByText(templateName, { exact: true })).toBeVisible();

	const sermonTitle = `Vorlagenpredigt ${RUN_ID}`;
	await page.goto('/sermons');
	const createSermon = page.locator('[data-tour-target="sermon-create"]');
	await createSermon.getByLabel('Titel').fill(sermonTitle);
	await createSermon.getByLabel('Geplanter Termin').fill('06.09.2026');
	await createSermon.getByLabel('Vorlage').selectOption({ label: templateName });
	await createSermon.getByRole('button', { name: 'Erstellen' }).click();
	await page.getByRole('tab', { name: 'Markdown' }).click();
	await expect(page.getByRole('textbox', { name: 'Markdown' })).toHaveValue(
		new RegExp(templateMarker)
	);

	let deliveries = page.getByTestId('sermon-deliveries');
	await deliveries.getByLabel('Datum').fill('13.09.2026');
	await deliveries.getByLabel('Ort').fill('Gemeinde Nord');
	await deliveries.getByRole('button', { name: 'Durchführung hinzufügen' }).click();
	deliveries = page.getByTestId('sermon-deliveries');
	await expect(deliveries).toContainText('13.09.2026');
	await expect(deliveries).toContainText('Gemeinde Nord');
	await deliveries.getByLabel('Datum').fill('04.10.2026');
	await deliveries.getByLabel('Ort').fill('Hauskreis Süd');
	await deliveries.getByRole('button', { name: 'Durchführung hinzufügen' }).click();
	deliveries = page.getByTestId('sermon-deliveries');
	await expect(deliveries).toContainText('04.10.2026');
	await expect(deliveries).toContainText('Hauskreis Süd');

	await page.locator('.export-menu > summary').click();
	const wordDownload = page.waitForEvent('download');
	await page.locator('.export-menu').getByRole('link', { name: 'Word (.docx)' }).click();
	const wordPath = await (await wordDownload).path();
	expect(wordPath).not.toBeNull();
	expect((await readFile(wordPath!)).subarray(0, 2).toString('ascii')).toBe('PK');

	const pdfDownload = page.waitForEvent('download');
	await page.locator('.export-menu').getByRole('link', { name: 'PDF', exact: true }).click();
	const pdfPath = await (await pdfDownload).path();
	expect(pdfPath).not.toBeNull();
	expect((await readFile(pdfPath!)).subarray(0, 4).toString('ascii')).toBe('%PDF');

	await page.goto('/sermons');
	let card = page.getByTestId('sermon-card').filter({ hasText: sermonTitle });
	const outlineColumn = page.getByRole('group', { name: 'Gliederung' });
	// Exercise the headless library using a real mouse drag between visible column drop zones.
	await page.setViewportSize({ width: 1600, height: 1000 });
	const cardBody = card.locator('p').first();
	await cardBody.scrollIntoViewIfNeeded();
	const sourceBox = await cardBody.boundingBox();
	const targetBox = await outlineColumn.locator('ul').boundingBox();
	expect(sourceBox).not.toBeNull();
	expect(targetBox).not.toBeNull();
	const dragMove = page.waitForResponse(
		(response) => response.request().method() === 'POST' && response.url().includes('?/move')
	);
	await page.mouse.move(sourceBox!.x + sourceBox!.width / 2, sourceBox!.y + sourceBox!.height / 2);
	await page.mouse.down();
	await page.mouse.move(targetBox!.x + targetBox!.width / 2, targetBox!.y + 50, { steps: 20 });
	await page.mouse.up();
	expect((await dragMove).ok()).toBe(true);
	card = page.getByTestId('sermon-card').filter({ hasText: sermonTitle });
	await expect(
		outlineColumn.getByTestId('sermon-card').filter({ hasText: sermonTitle })
	).toBeVisible();
	await card.getByRole('link').focus();
	const keyboardMove = page.waitForResponse(
		(response) => response.request().method() === 'POST' && response.url().includes('?/move')
	);
	await card.getByRole('link').press('Alt+ArrowRight');
	expect((await keyboardMove).ok()).toBe(true);
	await expect(
		page
			.getByRole('group', { name: 'Bereit' })
			.getByTestId('sermon-card')
			.filter({ hasText: sermonTitle })
	).toBeVisible();
	// The library's own keyboard path works independently of the retained Alt+Arrow shortcut.
	const readyCard = page.getByTestId('sermon-card').filter({ hasText: sermonTitle });
	await readyCard.focus();
	await readyCard.press('Space');
	const libraryMove = page.waitForResponse(
		(response) => response.request().method() === 'POST' && response.url().includes('?/move')
	);
	await page.keyboard.press('Tab');
	expect((await libraryMove).ok()).toBe(true);
	await page.keyboard.press('Escape');
	await expect(
		page
			.getByRole('group', { name: 'Gehalten' })
			.getByRole('heading', { name: sermonTitle, exact: true })
	).toBeVisible();
	await expect(page).toHaveURL('/sermons');
	await page.getByRole('link', { name: sermonTitle, exact: true }).click();
	await expect(page.getByTestId('document-editor')).toBeVisible();
});

test('a normal account manages its own note snapshot while foreign and anonymous actions are rejected', async ({
	page,
	browser,
	request
}) => {
	await loginNewReader(page);
	const id = await createNoteFromLibrary(page);
	const slug = `reader-snapshot-${id}`;
	const original = `erste-fassung-${id}`;
	const updated = `privater-entwurf-${id}`;
	await saveMarkdownDocument(page, {
		title: NORMAL_PRIVATE_NOTE_TITLE,
		markdown: original,
		requestMarker: original
	});

	const controls = page.getByTestId('publication-controls');
	await controls.getByLabel('Webadresse').fill(slug);
	await controls.getByRole('button', { name: 'Schnappschuss freigeben' }).click();
	await expect(controls.getByRole('link', { name: 'Freigegebenen Link öffnen' })).toBeVisible();
	const shared = `/notes/published/${slug}`;
	expect(await (await request.get(shared)).text()).toContain(original);

	const foreignContext = await browser.newContext();
	try {
		const foreign = await foreignContext.newPage();
		await loginNewReader(foreign);
		for (const action of ['publish', 'unpublish']) {
			const result = await foreign.evaluate(
				async ({ id, action }) => {
					const form = new FormData();
					form.set('revision', '1');
					form.set('visibility', 'unlisted');
					form.set('slug', 'foreign-attempt');
					const response = await fetch(`/notes/${id}?/${action}`, {
						method: 'POST',
						headers: { accept: 'application/json' },
						body: form
					});
					return { status: response.status, body: await response.json() };
				},
				{ id, action }
			);
			expect(result).toMatchObject({ status: 404, body: { type: 'error' } });
			const anonymous = await request.post(`/notes/${id}?/${action}`, {
				headers: { origin: new URL(page.url()).origin, accept: 'application/json' },
				form: { revision: '1', visibility: 'unlisted', slug: 'anonymous-attempt' },
				maxRedirects: 0
			});
			expect(await anonymous.json()).toMatchObject({ type: 'redirect', status: 303 });
		}
	} finally {
		await foreignContext.close();
	}

	await saveMarkdownDocument(page, {
		title: NORMAL_PRIVATE_NOTE_TITLE,
		markdown: updated,
		requestMarker: updated
	});
	const oldSnapshot = await (await request.get(shared)).text();
	expect(oldSnapshot).toContain(original);
	expect(oldSnapshot).not.toContain(updated);
	await controls.getByRole('button', { name: 'Freigabe aktualisieren' }).click();
	await expect(controls).toContainText('Die Freigabe entspricht der Arbeitskopie.');
	const newSnapshot = await (await request.get(shared)).text();
	expect(newSnapshot).toContain(updated);
	expect(newSnapshot).not.toContain(original);
	const privateDraft = (await (await page.request.get(`/api/documents/${id}`)).json()).document
		.bodyMarkdown;

	await controls.getByRole('button', { name: 'Freigabe zurückziehen' }).click();
	await expect(controls.getByRole('button', { name: 'Schnappschuss freigeben' })).toBeVisible();
	expect((await request.get(shared)).status()).toBe(404);
	expect(
		(await (await page.request.get(`/api/documents/${id}`)).json()).document.bodyMarkdown
	).toBe(privateDraft);
});

test('note sharing permits only unlisted immutable snapshots and retires public discovery', async ({
	page,
	request
}) => {
	test.slow();
	await loginAs(page, SEED_ADMIN);

	// The deterministic fixture itself demonstrates that a newer working copy does not leak into its
	// existing public snapshot.
	await page.goto(`/notes/${SEED_ADMIN_PUBLISHED_NOTE_ID}`);
	await expect(page.getByTestId('publication-controls')).toContainText(
		'Die Arbeitskopie enthält neuere Änderungen.'
	);
	const seededPublic = await request.get('/notes/published/demo-gnade-die-traegt');
	expect(await seededPublic.text()).not.toContain('Noch unveröffentlichte Ergänzung');

	await createNoteFromLibrary(page);
	const title = `Schnappschuss-Test ${RUN_ID}`;
	const slug = `snapshot-${RUN_ID}`;
	const oldMarker = `oeffentlich-alt-${RUN_ID}`;
	const newMarker = `arbeitskopie-neu-${RUN_ID}`;
	await saveMarkdownDocument(page, {
		title,
		markdown: `## Erste Fassung\n\n${oldMarker}\n`,
		requestMarker: oldMarker
	});

	let controls = page.getByTestId('publication-controls');
	await expect(controls.locator('select[name="visibility"]')).toHaveCount(0);
	await expect(controls).toContainText('Jeder mit dem Link');
	const forgedPublic = await page.evaluate(async () => {
		const id = location.pathname.split('/').at(-1);
		const { document } = await fetch(`/api/documents/${id}`).then((r) => r.json());
		const body = new FormData();
		body.set('revision', String(document.revision));
		body.set('visibility', 'public');
		body.set('slug', `forged-public-${id}`);
		return fetch(`${location.pathname}?/publish`, { method: 'POST', body }).then((r) => r.json());
	});
	expect(forgedPublic).toMatchObject({ type: 'failure', status: 400 });
	expect(JSON.stringify(forgedPublic)).toContain('visibility');
	await controls.getByLabel('Webadresse').fill(slug);
	await controls.getByLabel('Kurzbeschreibung').fill(`Snapshot-Test ${RUN_ID}`);
	await controls.getByRole('button', { name: 'Schnappschuss freigeben' }).click();
	await expect(controls.getByRole('link', { name: 'Freigegebenen Link öffnen' })).toBeVisible();

	const publicPage = await page.context().newPage();
	const publicResponse = await publicPage.goto(`/notes/published/${slug}`);
	expect(publicResponse?.status()).toBe(200);
	expect(publicResponse?.headers()['x-robots-tag']).toBe('noindex, nofollow');
	await expect(publicPage.getByText(oldMarker)).toBeVisible();

	await page.getByRole('tab', { name: 'Markdown' }).click();
	const markdown = page.getByRole('textbox', { name: 'Markdown' });
	const changed = page.waitForResponse(
		(response) =>
			response.request().method() === 'PATCH' &&
			(response.request().postData()?.includes(newMarker) ?? false)
	);
	await markdown.fill(`## Zweite Fassung\n\n${newMarker}\n`);
	await markdown.press('Control+s');
	expect((await changed).ok()).toBe(true);
	await expect(controls).toContainText('Die Arbeitskopie enthält neuere Änderungen.');

	await publicPage.reload();
	await expect(publicPage.getByText(oldMarker)).toBeVisible();
	await expect(publicPage.getByText(newMarker)).toHaveCount(0);

	await controls.getByRole('button', { name: 'Freigabe aktualisieren' }).click();
	await expect(controls).toContainText('Die Freigabe entspricht der Arbeitskopie.');
	await publicPage.reload();
	await expect(publicPage.getByText(newMarker)).toBeVisible();
	await expect(publicPage.getByText(oldMarker)).toHaveCount(0);
	await publicPage.close();

	await createNoteFromLibrary(page);
	const unlistedTitle = `Nicht gelisteter Test ${RUN_ID}`;
	const unlistedSlug = `unlisted-${RUN_ID}`;
	await saveMarkdownDocument(page, {
		title: unlistedTitle,
		markdown: `## Nur per Link\n\nunlisted-marker-${RUN_ID}\n`,
		requestMarker: `unlisted-marker-${RUN_ID}`
	});
	controls = page.getByTestId('publication-controls');

	await controls.getByLabel('Webadresse').fill(unlistedSlug);
	await controls.getByRole('button', { name: 'Schnappschuss freigeben' }).click();
	await expect(controls.getByRole('link', { name: 'Freigegebenen Link öffnen' })).toBeVisible();

	const directUnlisted = await request.get(`/notes/published/${unlistedSlug}`);
	expect(directUnlisted.status()).toBe(200);
	expect(directUnlisted.headers()['cache-control']).toBe('private, no-store');
	expect(directUnlisted.headers()['x-robots-tag']).toBe('noindex, nofollow');
	const directUnlistedHtml = await directUnlisted.text();
	expect(directUnlistedHtml).toContain(unlistedTitle);
	expect(directUnlistedHtml).toContain('<meta name="robots" content="noindex, nofollow"');

	for (const path of ['/notes/published', '/notes/published/feed.xml', '/sitemap.xml']) {
		const response = await request.get(path);
		expect(response.status()).toBe(path === '/sitemap.xml' ? 200 : 410);
		if (path !== '/sitemap.xml')
			expect(response.headers()['x-robots-tag']).toBe('noindex, nofollow');
		const body = await response.text();
		expect(body).not.toContain(slug);
		expect(body).not.toContain(unlistedSlug);
		expect(body).not.toContain(NORMAL_PRIVATE_NOTE_TITLE);
	}
	await controls.getByRole('button', { name: 'Freigabe zurückziehen' }).click();
	await expect(controls.getByRole('link', { name: 'Freigegebenen Link öffnen' })).toHaveCount(0);
	expect((await request.get(`/notes/published/${unlistedSlug}`)).status()).toBe(404);
	await page.goto('/notes');
	await expect(page.locator('a[href="/notes/published"]')).toHaveCount(0);
	const signedInIndex = await page.goto('/notes/published');
	expect(signedInIndex?.headers()['cache-control']).toBe('private, no-store');

	const robots = await request.get('/robots.txt');
	expect(robots.headers()['cache-control']).toContain('public');
	const robotsBody = await robots.text();
	expect(robotsBody).toContain('Disallow: /notes');
	expect(robotsBody).toContain('Allow: /notes/published');
	expect(robotsBody).toContain('Disallow: /sermons');
});

test('the personal document API is additive while the legacy notes response stays compatible', async ({
	page,
	request
}) => {
	const unauthenticated = await request.get('/api/v1/documents', {
		headers: { origin: 'http://localhost:4173' }
	});
	expect(unauthenticated.status()).toBe(403);
	expect((await unauthenticated.json()).error.code).toBe('personal_scope_required');

	await loginAs(page, SEED_READER);
	const documentsResponse = await page.evaluate(async () => {
		const response = await fetch('/api/v1/documents?kind=note');
		return {
			status: response.status,
			cache: response.headers.get('cache-control'),
			body: await response.json()
		};
	});
	expect(documentsResponse.status).toBe(200);
	expect(documentsResponse.cache).toBe('private, no-store');
	expect(documentsResponse.body.documents).toEqual(
		expect.arrayContaining([
			expect.objectContaining({
				id: SEED_PRIVATE_NOTE_ID,
				kind: 'note',
				visibility: 'private'
			}),
			expect.objectContaining({
				source: 'legacy-verse-comment',
				legacyVerseCommentId: expect.any(String)
			})
		])
	);

	const detailResponse = await page.evaluate(async (id) => {
		const response = await fetch(`/api/v1/documents/${id}`);
		return {
			status: response.status,
			cache: response.headers.get('cache-control'),
			body: await response.json()
		};
	}, SEED_PRIVATE_NOTE_ID);
	expect(detailResponse.status).toBe(200);
	expect(detailResponse.cache).toBe('private, no-store');
	expect(detailResponse.body).toMatchObject({
		id: SEED_PRIVATE_NOTE_ID,
		tags: ['Bibelstudium/Johannes'],
		passages: [
			{
				resourceId: null,
				start: { book: 43, chapter: 3, verse: 16 },
				end: { book: 43, chapter: 3, verse: 16 }
			}
		]
	});

	const legacyResponse = await page.evaluate(async () => {
		const response = await fetch('/api/v1/notes');
		return {
			status: response.status,
			cache: response.headers.get('cache-control'),
			body: await response.json()
		};
	});
	expect(legacyResponse.status).toBe(200);
	expect(legacyResponse.cache).toBe('private, no-store');
	expect(Object.keys(legacyResponse.body)).toEqual(['notes']);
	expect(legacyResponse.body.notes).toEqual(
		expect.arrayContaining([
			expect.objectContaining({
				kind: 'translation',
				book: 43,
				chapter: 3,
				verse: 17,
				resourceId: 'SEEDDE',
				listId: null,
				itemId: null
			})
		])
	);
});

test('the notes workspace remains operable on mobile, by keyboard and in dark mode', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await loginAs(page, SEED_READER);
	await page.goto('/notes');
	await expect(page.getByTestId('notes-library')).toBeVisible();
	expect(
		await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
	).toBe(true);

	const darkMode = page.getByRole('button', { name: 'Dunkles Design' });
	await darkMode.focus();
	await expect(darkMode).toBeFocused();
	await darkMode.press('Enter');
	await expect(page.locator('html')).toHaveClass(/dark/);
	await page.reload();
	await expect(page.locator('html')).toHaveClass(/dark/);

	await page.goto(`/notes/${SEED_PRIVATE_NOTE_ID}`);
	await expect(page.getByTestId('document-workspace')).toBeVisible();
	await expect(page.getByTestId('document-details')).toBeVisible();
	expect(
		await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
	).toBe(true);

	const title = page.getByLabel('Titel');
	await title.focus();
	await expect(title).toBeFocused();
	await title.press('Control+m');
	await expect(page.getByRole('tab', { name: 'Markdown' })).toHaveAttribute(
		'aria-selected',
		'true'
	);

	// Restore the deterministic account preference for subsequent manual use and future suites.
	const lightMode = page.getByRole('button', { name: 'Helles Design' });
	await lightMode.press('Enter');
	await expect(page.locator('html')).not.toHaveClass(/dark/);
});

test('reference context works in the Zen editor and keeps the saved document in the sidecar', async ({
	page,
	context
}) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await loginNewReader(page);
	await page.goto('/notes/import');
	await page.getByLabel('Word-/Markdown-Dateien oder ZIP-Archiv').setInputFiles({
		name: 'context.md',
		mimeType: 'text/markdown',
		buffer: Buffer.from('---\ntitle: Kontext-Ausarbeitung\ntype: sermon\n---\nJoh 3,16 und Mt 3,12')
	});
	await page.getByRole('button', { name: 'Importvorschau erstellen' }).click();
	await page.getByRole('button', { name: 'Als privates Dokument importieren' }).click();
	await expect(page).toHaveURL(/\/notes\/[0-9a-f-]+$/);
	const id = new URL(page.url()).pathname.split('/').at(-1)!;
	const readerUrl =
		'/1Mo1,1?layout=columns-2&tab=1.1:SEEDDE:A:1Mo1,1&tab=2.1:SEEDPLAIN:B:1Mo2,1&active=1.1&active=2.1&focus=1';
	await page.goto(`/notes/${id}?returnTo=${encodeURIComponent(readerUrl)}`);
	await page
		.getByTestId('document-editor')
		.getByRole('button', { name: 'Zen-Modus', exact: true })
		.click();
	const zen = page.getByRole('dialog', { name: 'Zen-Modus', exact: true });
	const reference = zen.locator('a.bible-reference[data-reference="Joh3,16"]');
	await reference.click({ button: 'right' });
	const contextMenu = page.getByRole('menu', { name: 'Bibelstelle öffnen oder kopieren' });
	await expect(zen.getByRole('menu')).toBeVisible();
	await contextMenu.getByRole('menuitem', { name: 'Vers kopieren', exact: true }).click();
	await expect(contextMenu.getByRole('menuitem', { name: 'Kopiert', exact: true })).toBeVisible();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Johannes 3,16\n');
	await page.keyboard.press('Escape');
	await expect(contextMenu).not.toBeVisible();
	await expect(zen).toBeVisible();
	await zen.locator('.document-prose').press('Control+End');
	await page.keyboard.type(' Ungespeicherter Zusatz.');
	await reference.click({ button: 'right' });
	await contextMenu.getByRole('menuitem', { name: 'In Tabgruppe B öffnen' }).click();
	const sidecar = page.getByTestId('reader-notes-sidecar');
	await expect(sidecar.getByTestId('reader-notes-sidecar-title')).toHaveValue(
		'Kontext-Ausarbeitung'
	);
	await expect(
		page
			.locator('.reader-tile')
			.nth(1)
			.getByRole('searchbox', { name: /Bibelstelle oder Suche in/ })
	).toHaveValue('Joh 3,16');
	await expect(sidecar.locator('.document-prose')).toContainText('Ungespeicherter Zusatz.');
	expect(
		(await (await page.request.get(`/api/documents/${id}`)).json()).document.bodyMarkdown
	).toContain('Ungespeicherter Zusatz.');
	await sidecar
		.getByTestId('document-editor')
		.evaluate((node) => node.setAttribute('data-preserved', 'yes'));
	const navigations: string[] = [];
	page.on('request', (request) => {
		if (request.isNavigationRequest() && request.resourceType() === 'document')
			navigations.push(request.url());
	});
	await sidecar.locator('a.bible-reference[data-reference="Mt3,12"]').click({ button: 'right' });
	await contextMenu.getByRole('menuitem', { name: 'In Tabgruppe A öffnen' }).click();
	await expect(
		page
			.locator('.reader-tile')
			.first()
			.getByRole('searchbox', { name: /Bibelstelle oder Suche in/ })
	).toHaveValue('Mt 3,12');
	await expect(sidecar.getByTestId('document-editor')).toHaveAttribute('data-preserved', 'yes');
	expect(navigations).toEqual([]);
	await page.reload();
	await expect(sidecar.getByTestId('reader-notes-sidecar-title')).toHaveValue(
		'Kontext-Ausarbeitung'
	);
});

test('editor selection tools, outline, counts and Zen mode preserve the same document', async ({
	page
}) => {
	await loginNewReader(page);
	await createNoteFromLibrary(page);
	await page.getByRole('tab', { name: 'Markdown' }).click();
	const source = '# Anfang\n\nHallo Welt\n\n## Ende\n\n' + 'Langer Absatz.\n\n'.repeat(35);
	await page.getByRole('textbox', { name: 'Markdown' }).fill(source);
	await page.getByRole('tab', { name: 'Visuell' }).click();
	const editor = page.getByTestId('document-editor');
	const prose = editor.locator('.document-prose');
	await expect(editor.getByTestId('document-counts')).toContainText('74 Wörter');
	const bounds = await editor.boundingBox();
	expect(bounds!.height).toBeLessThan(page.viewportSize()!.height);
	expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
	await prose.getByText('Hallo Welt', { exact: true }).selectText();
	const bubble = page.getByRole('toolbar', { name: 'Auswahl formatieren' });
	await expect(bubble).toBeVisible();
	const selectionBounds = await prose.getByText('Hallo Welt', { exact: true }).boundingBox();
	const bubbleBounds = await bubble.boundingBox();
	expect(Math.abs(bubbleBounds!.y - selectionBounds!.y)).toBeLessThan(100);
	await bubble.getByRole('button', { name: 'Hervorheben', exact: true }).click();
	await expect(prose.locator('mark')).toHaveText('Hallo Welt');
	await expect(bubble.getByRole('button', { name: 'Hervorheben', exact: true })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await bubble.getByRole('button', { name: 'Link bearbeiten' }).click();
	await page.getByLabel('Linkziel').fill('https://example.com');
	await page.getByRole('button', { name: 'Übernehmen', exact: true }).click();
	await expect(prose.locator('a[href="https://example.com"]')).toHaveText('Hallo Welt');
	const outline = editor.getByRole('complementary', { name: 'Inhalt und Verknüpfungen' });
	const outlinePanel = outline.locator('.outline-panel');
	await expect(outline.locator('.outline-strokes > span')).toHaveCount(2);
	await expect(outlinePanel).not.toBeVisible();
	await outline.locator('.outline-rail').hover();
	await expect(outlinePanel).toBeVisible();
	await outlinePanel.getByRole('button', { name: 'Ende', exact: true }).click();
	await expect(prose.locator('h2')).toBeInViewport();
	await prose.press('Control+Shift+f');
	const zen = page.getByRole('dialog', { name: 'Zen-Modus', exact: true });
	await expect(zen).toBeVisible();
	await expect(zen.locator('mark')).toHaveText('Hallo Welt');
	await expect(zen.getByTestId('document-counts')).toContainText('74 Wörter');
	await zen.locator('mark').scrollIntoViewIfNeeded();
	await zen.locator('mark').selectText();
	await zen
		.getByRole('toolbar', { name: 'Auswahl formatieren' })
		.getByRole('button', { name: 'Link bearbeiten' })
		.click();
	await zen.getByLabel('Linkziel').press('Escape');
	await expect(zen.getByLabel('Linkziel')).toHaveCount(0);
	await expect(zen).toBeVisible();
	await page.keyboard.press('Control+Shift+f');
	await expect(zen).toHaveCount(0);
	await editor.getByRole('button', { name: 'Zen-Modus', exact: true }).click();
	await expect(zen).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(zen).toHaveCount(0);
	await page.getByRole('tab', { name: 'Markdown' }).click();
	await page.getByRole('textbox', { name: 'Markdown' }).fill('Hallo Welt');
	await expect(editor.getByTestId('document-counts')).toHaveText('2 Wörter 10 Zeichen');
	await page.getByRole('textbox', { name: 'Markdown' }).press('Control+s');
	await expect(editor.locator('.save-status')).toHaveText('Gespeichert');
	await page.reload();
	await expect(page.locator('.document-prose')).toHaveText('Hallo Welt');
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(page.getByTestId('document-counts')).toBeInViewport();
	await page.getByRole('button', { name: 'Zen-Modus', exact: true }).click();
	await expect(zen).toBeVisible();
	await expect(zen.getByTestId('document-counts')).toBeInViewport();
	await page.getByRole('button', { name: 'Zen-Modus beenden', exact: true }).click();
	await expect(zen).toHaveCount(0);
});

test('the visual editor scrolls beyond the last line to the middle of the writing area', async ({
	page
}) => {
	await loginNewReader(page);
	const id = await createNoteFromLibrary(page);
	const editor = page.getByTestId('document-editor');
	const host = editor.locator('.editor-host');
	const end = 'Letzte Zeile der Notiz.';
	const lastLine = editor.getByText(end, { exact: true });

	await expect(editor.locator('.document-prose')).toHaveAttribute('contenteditable', 'true');
	expect(await host.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
	await saveMarkdownDocument(page, {
		title: 'Notiz zum Scrollen',
		markdown: 'Ein Absatz zum Schreiben.\n\n'.repeat(40) + end,
		requestMarker: end
	});
	await page.getByRole('tab', { name: 'Visuell', exact: true }).click();

	async function expectEndAtMiddle() {
		await expect(lastLine).toBeAttached();
		await host.hover();
		await page.mouse.wheel(0, 10_000);
		await expect
			.poll(() =>
				lastLine.evaluate((line) => {
					const area = line.closest('.editor-host')!.getBoundingClientRect();
					return Math.abs((line.getBoundingClientRect().bottom - area.top) / area.height - 0.5);
				})
			)
			.toBeLessThan(0.04);
		await expect(lastLine).toBeInViewport();
	}

	await expectEndAtMiddle();
	await page.setViewportSize({ width: 390, height: 844 });
	await editor.getByRole('button', { name: 'Zen-Modus', exact: true }).click();
	await expect(page.getByRole('dialog', { name: 'Zen-Modus', exact: true })).toBeVisible();
	await expectEndAtMiddle();

	await page.setViewportSize({ width: 1280, height: 720 });
	await page.goto(`/notes/${id}?returnTo=%2FJoh3%2C16`);
	await page.getByRole('button', { name: 'Im Arbeitsbereich öffnen', exact: true }).click();
	await expect(page.getByTestId('reader-notes-sidecar-editor')).toBeVisible();
	await expectEndAtMiddle();
});

test('slash commands create blocks and mentions add owner-private backlinks', async ({ page }) => {
	await loginNewReader(page);
	const targetId = await createNoteFromLibrary(page);
	await saveMarkdownDocument(page, {
		title: 'Zielbeitrag',
		markdown: 'Inhalt des Zielbeitrags',
		requestMarker: 'Zielbeitrag'
	});

	const sourceId = await createNoteFromLibrary(page);
	await page.getByLabel('Titel').fill('Quellbeitrag');
	const prose = page.getByTestId('document-editor').locator('.document-prose');
	await prose.click();
	await page.keyboard.type('/');
	const commands = page.getByRole('listbox', { name: 'Befehle' });
	await expect(commands).toBeVisible();
	await commands.getByRole('option', { name: /^Überschrift 2/ }).click();
	await page.keyboard.type('Einleitung');
	await page.keyboard.press('Enter');
	await page.keyboard.type('@Zielbeitrag');
	const ownDocuments = page.getByRole('listbox', { name: 'Eigene Beiträge' });
	await expect(ownDocuments.getByRole('option', { name: /Zielbeitrag/ })).toBeVisible();
	const linkedSave = page.waitForResponse(
		(response) =>
			response.request().method() === 'PATCH' &&
			response.url().endsWith(`/api/documents/${sourceId}`) &&
			(response.request().postData()?.includes(targetId) ?? false)
	);
	await ownDocuments.getByRole('option', { name: /Zielbeitrag/ }).click();
	await expect(prose.locator('h2')).toHaveText('Einleitung');
	await expect(prose.locator(`a[href="/notes/${targetId}"]`)).toHaveText('Zielbeitrag');
	expect((await linkedSave).ok()).toBe(true);
	await expect(page.getByTestId('document-editor').locator('.save-status')).toHaveText(
		'Gespeichert'
	);

	const sidePanel = page.getByRole('complementary', { name: 'Inhalt und Verknüpfungen' });
	await sidePanel.locator('.outline-rail').focus();
	await expect(sidePanel.getByRole('tab', { name: 'Verknüpfungen' })).toBeVisible();
	await sidePanel.getByRole('tab', { name: 'Verknüpfungen' }).click();
	const outgoing = sidePanel.getByRole('heading', { name: 'Verweist auf' }).locator('..');
	await expect(outgoing.getByRole('link', { name: /Zielbeitrag/ })).toBeVisible();
	await outgoing.getByRole('link', { name: /Zielbeitrag/ }).click();
	await expect(page).toHaveURL(`/notes/${targetId}`);

	const targetPanel = page.getByRole('complementary', { name: 'Inhalt und Verknüpfungen' });
	await targetPanel.locator('.outline-rail').focus();
	await expect(targetPanel.getByRole('tab', { name: 'Verknüpfungen' })).toBeVisible();
	await targetPanel.getByRole('tab', { name: 'Verknüpfungen' }).click();
	const incoming = targetPanel.getByRole('heading', { name: 'Hier erwähnt' }).locator('..');
	await expect(incoming.getByRole('link', { name: /Quellbeitrag/ })).toHaveAttribute(
		'href',
		`/notes/${sourceId}`
	);
});

test('sidecar search and passage filters survive reload and reader navigation', async ({
	page
}) => {
	await loginNewReader(page);
	await page.goto('/Joh3');
	await page.getByTestId('layout-picker').click();
	await page.getByTestId('reader-notes-sidecar-toggle').click();
	const sidecar = page.getByTestId('reader-notes-sidecar');
	const search = sidecar.getByRole('searchbox', { name: 'Dokumente durchsuchen' });
	const filter = sidecar.getByLabel('Nur Notizen zum aktuellen Kapitel');
	await search.fill('Gnade: Glaube & Liebe');
	await filter.check();
	await expect(page).toHaveURL(
		(url) =>
			url.searchParams.get('notesQuery') === 'Gnade: Glaube & Liebe' &&
			url.searchParams.get('notesFilter') === 'current'
	);
	await page.reload();
	await expect(search).toHaveValue('Gnade: Glaube & Liebe');
	await expect(filter).toBeChecked();
	const field = page
		.locator('.reader-tile')
		.first()
		.getByRole('searchbox', { name: /Bibelstelle oder Suche in/ });
	await field.fill('Joh 1');
	await field.press('Enter');
	await expect(page).toHaveURL(
		(url) => url.pathname === '/Joh1' && url.searchParams.get('notesFilter') === 'current'
	);
	await expect(search).toHaveValue('Gnade: Glaube & Liebe');
	await expect(filter).toBeChecked();
	await search.fill('');
	await filter.uncheck();
	await expect(page).toHaveURL(
		(url) => !url.searchParams.has('notesQuery') && !url.searchParams.has('notesFilter')
	);
	await page.reload();
	await expect(search).toHaveValue('');
	await expect(filter).not.toBeChecked();
});

test('the chapter-filtered sidecar reloads on chapter or link-group changes, not verse scrolling', async ({
	page
}) => {
	await loginNewReader(page);
	await page.setViewportSize({ width: 1280, height: 300 });
	// Freeze chapter streams while allowing the sidecar's workspace filters to autosave.
	await page.route(/\/api\/reader\/\d+\/\d+(?:\?|$)/, (route) => route.abort());
	await page.goto('/Joh3');
	await page.getByTestId('layout-picker').click();
	await page.getByTestId('reader-notes-sidecar-toggle').click();
	const sidecar = page.getByTestId('reader-notes-sidecar');
	const requests: URL[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (url.pathname === '/api/documents') requests.push(url);
	});
	await sidecar.getByLabel('Nur Notizen zum aktuellen Kapitel').check();
	await expect
		.poll(() => requests.some((url) => url.searchParams.get('passage') === 'Joh 3'))
		.toBe(true);
	await expect(sidecar.getByText('Keine passenden Dokumente gefunden.')).toBeVisible();
	const beforeScroll = requests.length;
	await page
		.locator('.flow-column')
		.first()
		.evaluate((element) => {
			element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
			element.scrollTop = element.scrollHeight;
			element.dispatchEvent(new Event('scroll'));
		});
	await expect(
		page
			.locator('.reader-tile')
			.first()
			.getByRole('searchbox', { name: /Bibelstelle oder Suche in/ })
	).toHaveValue(/Joh 3,\d+/);
	// Longer than both reader and library debounce; no verse-level request may appear afterwards.
	await page.waitForTimeout(700);
	expect(requests.length).toBe(beforeScroll);
	const tile = page.locator('.reader-tile').first();
	await tile.getByRole('button', { name: /Tabgruppe für/ }).click();
	await page.getByRole('menuitemradio', { name: 'B', exact: true }).click();
	await expect.poll(() => requests.length).toBeGreaterThan(beforeScroll);
	const field = tile.getByRole('searchbox', { name: /Bibelstelle oder Suche in/ });
	await field.fill('Joh 1');
	await field.press('Enter');
	await expect
		.poll(() => requests.some((url) => url.searchParams.get('passage') === 'Joh 1'))
		.toBe(true);
	expect(requests.every((url) => !url.searchParams.has('resource'))).toBe(true);
});

test('preparations keep multiple live collections beside the editor', async ({ page }) => {
	await loginNewReader(page);
	await page.goto('/lists');
	await page.getByPlaceholder('Neue Stellensammlung').fill('Gesammelte Hoffnung');
	await page.getByRole('button', { name: 'Neue Stellensammlung' }).click();
	await expect(page).toHaveURL(/\/lists\//);
	const firstListId = new URL(page.url()).pathname.split('/').at(-1)!;
	await page.getByPlaceholder('Joh 3,16').fill('Joh 3,16');
	await page.getByRole('button', { name: 'Zur Stellensammlung hinzufügen' }).click();
	await expect(page.getByRole('link', { name: 'Johannes 3,16' })).toBeVisible();
	await page.goto('/sermons');
	await page.getByLabel('Titel').fill('Vorbereitung mit Sammlungen');
	await page.getByRole('button', { name: 'Erstellen', exact: true }).click();
	await expect(page.getByTestId('document-editor')).toBeVisible();
	const preparationUrl = page.url();
	const collections = page.getByTestId('preparation-collections');
	await collections.getByLabel('Vorhandene Stellensammlung').selectOption(firstListId);
	await collections.getByRole('button', { name: 'Stellensammlung verknüpfen' }).click();
	await expect(collections.getByRole('link', { name: 'Joh 3,16' })).toBeVisible();
	await collections.getByText('Neue Stellensammlung anlegen', { exact: true }).click();
	await collections.getByLabel('Name der Stellensammlung').fill('Weitere Gedanken');
	await collections.getByRole('button', { name: 'Anlegen und verknüpfen' }).click();
	await expect(collections.getByTestId('preparation-collection')).toHaveCount(2);
	const collectionLink = collections.getByRole('link', { name: 'Weitere Gedanken' });
	const collectionUrl = await collectionLink.getAttribute('href');
	await collectionLink.click();
	// The editor may resume navigation after flushing. Wait for the destination before filling its form.
	await expect(page).toHaveURL(collectionUrl!);
	await page.getByPlaceholder('Joh 3,16').fill('Joh 1,1');
	await page.getByRole('button', { name: 'Zur Stellensammlung hinzufügen' }).click();
	await expect(page.getByRole('link', { name: 'Johannes 1,1' })).toBeVisible();
	await page.goto(preparationUrl);
	await expect(collections.getByRole('link', { name: 'Joh 1,1' })).toBeVisible();
	await expect(collections.getByRole('link', { name: 'Joh 3,16' })).toBeVisible();
	await collections.getByRole('button', { name: 'Gesammelte Hoffnung lösen' }).click();
	await expect(collections.getByTestId('preparation-collection')).toHaveCount(1);
	await page.reload();
	await expect(collections.getByRole('link', { name: 'Weitere Gedanken' })).toBeVisible();
	await expect(collections.getByRole('link', { name: 'Gesammelte Hoffnung' })).toHaveCount(0);
});

test('the account default Bible controls preview and inserted quotations inside and outside the reader', async ({
	page
}) => {
	await loginNewReader(page);
	await page.goto('/account?tab=appearance');
	const settings = page.getByTestId('default-bible-settings');
	await settings.getByLabel('Standardübersetzung', { exact: true }).selectOption('SEEDPLAIN');
	await settings.getByRole('button', { name: 'Standardübersetzung speichern' }).click();
	await expect(settings.getByRole('status')).toBeVisible();
	await page.reload();
	await expect(settings.getByLabel('Standardübersetzung', { exact: true })).toHaveValue(
		'SEEDPLAIN'
	);
	const invalid = await page.request.post('/account?/defaultBible', {
		headers: { origin: new URL(page.url()).origin },
		form: { defaultBibleId: 'SEEDLEX' }
	});
	expect(await invalid.json()).toMatchObject({ type: 'failure', status: 400 });
	const id = await createNoteFromLibrary(page);
	await page.getByLabel('Titel', { exact: true }).fill('Bevorzugte Übersetzung');
	await page.getByRole('tab', { name: 'Markdown', exact: true }).click();
	await page.getByRole('textbox', { name: 'Markdown', exact: true }).fill('Joh 3,16');
	await page.getByRole('tab', { name: 'Visuell', exact: true }).click();
	const reference = page.getByTestId('document-editor').locator('a.verse-ref').first();
	const loaded = page.waitForResponse(
		(response) => new URL(response.url()).pathname === '/api/reader/bibles/SEEDPLAIN/43/3'
	);
	await reference.hover();
	expect((await loaded).ok()).toBe(true);
	const preview = page.getByTestId('bible-reference-preview');
	await expect(preview).toContainText('Schlicht');
	await preview.getByRole('button', { name: 'Bibeltext einfügen' }).click();
	await expect(page.getByTestId('document-editor').locator('blockquote')).toContainText('Schlicht');
	await expect
		.poll(
			async () =>
				(await (await page.request.get(`/api/documents/${id}`)).json()).document.bodyMarkdown
		)
		.toContain('Schlicht');
	await page.goto('/Joh1');
	await page.getByTestId('layout-picker').click();
	await page.getByTestId('reader-notes-sidecar-toggle').click();
	const sidecar = page.getByTestId('reader-notes-sidecar');
	await sidecar
		.getByTestId('reader-notes-library')
		.getByRole('button', { name: /^Bevorzugte Übersetzung/ })
		.click();
	await expect(sidecar.getByTestId('reader-notes-sidecar-title')).toHaveValue(
		'Bevorzugte Übersetzung'
	);
	await sidecar.getByRole('tab', { name: 'Visuell', exact: true }).click();
	const sidecarLoad = page.waitForResponse(
		(response) => new URL(response.url()).pathname === '/api/reader/bibles/SEEDPLAIN/43/3'
	);
	await sidecar.locator('a.verse-ref').first().hover();
	expect((await sidecarLoad).ok()).toBe(true);
	await expect(preview).toContainText('Schlicht');
});

test('workflow metadata and continued visual typing share the autosave revision queue', async ({
	page
}) => {
	await loginNewReader(page);
	await page.goto('/sermons');
	await page.getByLabel('Titel', { exact: true }).fill('Workflow und Schreiben');
	await page.getByRole('button', { name: 'Erstellen', exact: true }).click();
	await expect(page).toHaveURL(/\/notes\/[0-9a-f-]+/u);
	const id = new URL(page.url()).pathname.split('/').at(-1)!;
	const visual = page.getByRole('textbox', { name: 'Schreibe deine Gedanken …', exact: true });
	const workflow = page.getByTestId('sermon-workflow');
	await workflow.getByLabel('Arbeitsstand').selectOption('research');
	await workflow.getByLabel('Reihe').fill('Während des Schreibens');
	let release!: () => void;
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	let metadataReceived = false;
	const statuses: number[] = [];
	page.on('response', (response) => {
		if (response.url().endsWith(`/api/documents/${id}`) && response.request().method() === 'PATCH')
			statuses.push(response.status());
	});
	await page.route(`**/api/documents/${id}`, async (route) => {
		if (route.request().method() !== 'PATCH' || !route.request().postDataJSON().sermonStatus)
			return route.continue();
		const response = await route.fetch();
		metadataReceived = true;
		await held;
		await route.fulfill({ response });
	});
	await workflow.getByRole('button', { name: 'Arbeitsstand speichern' }).click();
	await expect.poll(() => metadataReceived).toBe(true);
	try {
		await expect(workflow.getByRole('button', { name: /speicher/i })).toBeDisabled();
		await visual.press('Control+End');
		await visual.press('Enter');
		await visual.pressSequentially('Text während langsamer Metadatenantwort');
		await visual.press('Control+s');
		// Hold the metadata response past the 650 ms autosave debounce to exercise overlapping saves.
		await page.waitForTimeout(900);
	} finally {
		release();
	}
	await expect(workflow.getByRole('status')).toHaveText('Gespeichert');
	await expect(page.locator('.save-status')).toHaveText('Gespeichert');
	const result = await (await page.request.get(`/api/documents/${id}`)).json();
	expect(result.document).toMatchObject({
		sermonStatus: 'research',
		sermonSeries: 'Während des Schreibens'
	});
	expect(result.document.bodyMarkdown).toContain('Text während langsamer Metadatenantwort');
	expect(statuses).toEqual([200, 200]);
	await page.reload();
	await expect(visual).toContainText('Text während langsamer Metadatenantwort');
});

test('pending visual text survives immediate save, mode switches and navigation', async ({
	page
}) => {
	await loginNewReader(page);
	const id = await createNoteFromLibrary(page);
	const visual = page.getByRole('textbox', { name: 'Schreibe deine Gedanken …', exact: true });
	await visual.pressSequentially('Sofort speichern Joh 3,16');
	const saved = page.waitForResponse(
		(response) =>
			response.url().endsWith(`/api/documents/${id}`) && response.request().method() === 'PATCH'
	);
	await visual.press('Control+s');
	expect((await saved).ok()).toBe(true);
	await expect(page.locator('.save-status')).toHaveText('Gespeichert');
	await visual.pressSequentially(' und Moduswechsel');
	await visual.press('Control+m');
	const markdown = page.getByRole('textbox', { name: 'Markdown', exact: true });
	await expect(markdown).toHaveValue('Sofort speichern Joh 3,16 und Moduswechsel\n');
	await markdown.fill('**Sofort speichern** Joh 3,16 und Moduswechsel');
	await markdown.press('Control+m');
	await expect(visual.locator('strong')).toHaveText('Sofort speichern');
	await visual.press('Control+End');
	await visual.pressSequentially(' vor Navigation');
	await page.getByRole('link', { name: 'Zur Notizbibliothek', exact: true }).click();
	await expect(page).toHaveURL(/\/notes$/u);
	await page.goto(`/notes/${id}`);
	await expect(visual).toContainText('Sofort speichern Joh 3,16 und Moduswechsel vor Navigation');
	await expect(visual.locator('a[data-reference="Joh3,16"]')).toHaveCount(1);
});

test('duplicate sermon template names return an explained conflict and preserve the entered draft', async ({
	page
}) => {
	await loginNewReader(page);
	await page.goto('/sermons/templates');
	const create = page.locator('form[action="?/create"]');
	await create.locator('input[name="name"]').fill('Gleicher Name');
	await create.locator('textarea').fill('Erste Vorlage');
	await create.getByRole('button', { name: 'Vorlage erstellen' }).click();
	await expect(page.locator('summary').filter({ hasText: 'Gleicher Name' })).toBeVisible();
	await create.locator('input[name="name"]').fill('Gleicher Name');
	await create.locator('textarea').fill('Nicht verlorener neuer Entwurf');
	const response = page.waitForResponse(
		(response) =>
			response.request().method() === 'POST' && new URL(response.url()).searchParams.has('/create')
	);
	await create.getByRole('button', { name: 'Vorlage erstellen' }).click();
	expect(await (await response).json()).toMatchObject({ type: 'failure', status: 409 });
	const nativeConflict = await page.request.post('/sermons/templates?/create', {
		headers: { accept: 'text/html', origin: new URL(page.url()).origin },
		form: { name: 'Gleicher Name', bodyMarkdown: 'Nativer Konflikt' }
	});
	expect(nativeConflict.status()).toBe(409);
	await expect(page.getByRole('alert')).toContainText('bereits vorhanden');
	await expect(create.locator('textarea')).toHaveValue('Nicht verlorener neuer Entwurf');
	await create.locator('input[name="name"]').fill('Zweite Vorlage');
	await create.getByRole('button', { name: 'Vorlage erstellen' }).click();
	await page.locator('summary').filter({ hasText: 'Zweite Vorlage' }).click();
	const second = page
		.locator('details')
		.filter({ has: page.locator('summary').filter({ hasText: 'Zweite Vorlage' }) });
	await second.locator('input[name="name"]').fill('Gleicher Name');
	await second.locator('textarea').fill('Nachtrag beim Umbenennen');
	const rename = page.waitForResponse(
		(response) =>
			response.request().method() === 'POST' && new URL(response.url()).searchParams.has('/update')
	);
	await second.getByRole('button', { name: 'Speichern', exact: true }).click();
	expect(await (await rename).json()).toMatchObject({ type: 'failure', status: 409 });
	await expect(page.getByRole('alert')).toContainText('bereits vorhanden');
	await expect(second.locator('textarea')).toHaveValue('Nachtrag beim Umbenennen');
	await page.reload();
	await expect(page.locator('summary')).toHaveText(['Gleicher Name', 'Zweite Vorlage']);
	await page.locator('summary').filter({ hasText: 'Zweite Vorlage' }).click();
	await expect(second.locator('textarea')).toHaveValue('Nicht verlorener neuer Entwurf');
});
