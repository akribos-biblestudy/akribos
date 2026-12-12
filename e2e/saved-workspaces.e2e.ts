import { expect, test, type Page } from '@playwright/test';
import { createDb } from '../src/lib/server/db/client.ts';
import { eq } from 'drizzle-orm';
import { users, passwordResets, savedReaderWorkspaces } from '../src/lib/server/db/schema.ts';
import { createHash } from 'node:crypto';
import { hashPassword } from '../src/lib/server/auth/password.ts';
import { testDatabaseUrl } from '../scripts/lib/test-database.ts';

async function loginExistingReader(page: Page, email: string, password: string) {
	await page.goto('/login?redirectTo=%2Faccount');
	await page.getByLabel('E-Mail-Adresse').fill(email);
	await page.getByRole('button', { name: 'Weiter', exact: true }).click();
	await page.getByLabel('Passwort', { exact: true }).fill(password);
	await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
	await expect(page).toHaveURL(/\/account$/);
}

async function createReaderAccount(withPasswordReset = false) {
	const email = `saved-workspace-${crypto.randomUUID()}@example.com`;
	const password = 'ein-sicheres-passwort';
	const userId = crypto.randomUUID();
	const resetToken = withPasswordReset ? crypto.randomUUID() : null;
	// Each scenario gets an isolated account without consuming the shared IP's registration quota.
	// Registration and verification themselves are covered by the account suite.
	const { db, client } = createDb(
		process.env.E2E_DATABASE_URL ??
			testDatabaseUrl(
				process.env.DATABASE_URL ?? 'postgres://strongs:strongs@localhost:5432/strongs'
			),
		{ max: 1 }
	);
	try {
		await db.insert(users).values({
			id: userId,
			email,
			passwordHash: await hashPassword(password),
			displayName: 'Arbeitsbereich Reader',
			emailVerifiedAt: new Date(),
			tourCompletedAt: new Date()
		});
		if (resetToken)
			await db.insert(passwordResets).values({
				id: createHash('sha256').update(resetToken).digest('hex'),
				userId,
				expiresAt: new Date(Date.now() + 15 * 60_000)
			});
	} finally {
		await client.end();
	}
	return { email, password, resetToken, userId };
}

async function loginReader(page: Page) {
	const account = await createReaderAccount();
	await loginExistingReader(page, account.email, account.password);
	return account;
}

async function openMenu(page: Page) {
	await page.getByRole('button', { name: 'Arbeitsbereiche', exact: true }).click();
	return page.getByRole('menu', { name: 'Arbeitsbereiche', exact: true });
}

async function saveWorkspace(page: Page, name: string) {
	const menu = await openMenu(page);
	await menu.getByRole('menuitem', { name: 'Neuer Arbeitsbereich …' }).click();
	const dialog = page.getByRole('dialog', { name: 'Neuer Arbeitsbereich', exact: true });
	await dialog.getByLabel('Name', { exact: true }).fill(name);
	await dialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
	await expect(dialog).not.toBeVisible();
	await expect
		.poll(
			async () =>
				(await (await page.request.get('/api/reader/workspaces')).json()).workspaces.find(
					(entry: { name: string }) => entry.name === name
				)?.isActive
		)
		.toBe(true);
	await expect(page.locator('.reader-tile').first()).toBeVisible();
}

async function manageWorkspace(page: Page, name: string) {
	const menu = await openMenu(page);
	await menu.getByRole('menuitem', { name: `Arbeitsbereich „${name}“ bearbeiten` }).click();
	return page.getByRole('dialog', { name: 'Arbeitsbereich bearbeiten' });
}

const state =
	'layout=grid-4&tab=1.1:SEEDDE:A:Joh3,16&tab=1.2:SEEDPLAIN:A:Joh3,16&tab=2.1:STRONGS_GREEK:A:Joh3,16&tab=3.1:SEEDDE:B:Joh1,1&active=1.1&active=2.1&active=3.1&focus=1&lookup=2.1:G25&source=2.1:SEEDDE&sourceRef=2.1:Joh3,16&word=2.1:geliebt&search=3.1:Wort';

for (const entry of ['login', 'password reset'] as const) {
	test(`a new account without JavaScript can initialize and update its workspace after ${entry}`, async ({
		browser,
		baseURL
	}) => {
		const context = await browser.newContext({
			baseURL,
			javaScriptEnabled: false,
			storageState: { cookies: [], origins: [] }
		});
		try {
			const page = await context.newPage();
			const account = await createReaderAccount(entry === 'password reset');
			if (account.resetToken) {
				await page.goto(`/password-reset/${account.resetToken}`);
				await page.getByLabel('Passwort', { exact: true }).fill(account.password);
				await page.getByLabel('Passwort wiederholen', { exact: true }).fill(account.password);
				await page.getByRole('button', { name: 'Speichern', exact: true }).click();
				await expect(page).toHaveURL(/\/account$/);
			} else {
				// Other suites temporarily publish Bible fixtures. Use a fixed guest selection so
				// login adoption does not depend on the public resource count of a parallel test.
				await context.addCookies([{ name: 'columns', value: 'SEEDDE,SEEDPLAIN', url: baseURL! }]);
				await loginExistingReader(page, account.email, account.password);
			}
			await page.goto('/Joh3,16');
			// Login adopts guest columns; password reset preserves the untouched provisional view.
			await expect(page.locator('.reader-tile')).toHaveCount(entry === 'login' ? 2 : 1);
			const field = page.getByRole('searchbox').first();
			await field.fill('1Mo1,3');
			await field.press('Enter');
			await expect(page).toHaveURL((url) => url.pathname === '/1Mo1,3');
			await expect(field).toHaveValue('1Mo 1,3');
			const first = await workspaceSelection(page);
			expect(first.activeSavedWorkspaceId).toBeTruthy();
			expect(first.activeSavedWorkspaceVersion).toBe(1);
			await field.fill('Joh3,16');
			await field.press('Enter');
			await expect(page).toHaveURL((url) => url.pathname === '/Joh3,16');
			const second = await workspaceSelection(page);
			expect(second.activeSavedWorkspaceId).toBe(first.activeSavedWorkspaceId);
			expect(second.activeSavedWorkspaceContentVersion).toBeGreaterThan(
				first.activeSavedWorkspaceContentVersion!
			);
		} finally {
			await context.close();
		}
	});
}

test('starts with an active default, copies the current view and autosaves changes independently', async ({
	page
}) => {
	await loginReader(page);
	let menu = await openMenu(page);
	await expect(menu.getByRole('menuitem', { name: 'Standard', exact: true })).toHaveAttribute(
		'aria-current',
		'true'
	);
	await page.keyboard.press('Escape');
	await page.goto(`/Joh3,16?${state}`);
	await expect(page.locator('.reader-tile')).toHaveCount(4);
	await expect(page.locator('.reader-tile').nth(2).getByRole('searchbox')).toHaveValue('Wort');
	const splitter = page.getByRole('separator', { name: 'Spaltenbreite anpassen' });
	await splitter.focus();
	await splitter.press('ArrowRight');
	const savedWidth = await splitter.getAttribute('aria-valuenow');
	await saveWorkspace(page, 'Johannes-Studium');
	const response = await page.request.get('/api/reader/workspaces');
	expect(response.headers()['cache-control']).toBe('private, no-store');
	const { workspaces } = await response.json();
	expect(workspaces).toHaveLength(2);
	expect(Object.keys(workspaces[0]).sort()).toEqual(['id', 'isActive', 'name', 'revision']);
	menu = await openMenu(page);
	await expect(
		menu.getByRole('menuitem', { name: 'Johannes-Studium', exact: true })
	).toHaveAttribute('aria-current', 'true');
	await page.keyboard.press('Escape');
	await expect(page.locator('.reader-tile')).toHaveCount(4);
	await expect(splitter).toHaveAttribute('aria-valuenow', savedWidth!);
	await expect(page.locator('.reader-tile').nth(1).getByRole('searchbox')).toHaveValue('G25');
	await page.reload();
	await expect(page).toHaveURL(
		(url) =>
			url.searchParams.get('focus') === '1' && url.searchParams.get('source') === '2.1:SEEDDE'
	);
	expect(new URL(page.url()).searchParams.getAll('tab')).toContain('3.1:SEEDDE:B:Joh1,1');
	let dialog = await manageWorkspace(page, 'Johannes-Studium');
	await expect(dialog.getByRole('checkbox')).toHaveCount(0);
	await expect(dialog.getByRole('button', { name: 'Löschen …' })).toBeDisabled();
	await dialog.getByLabel('Name', { exact: true }).fill('Meine Wortstudie');
	await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(dialog).not.toBeVisible();
	const search = page.locator('.reader-tile').first().getByRole('searchbox');
	await search.fill('Liebe');
	await search.press('Enter');
	await expect(page).toHaveURL((url) => url.searchParams.getAll('search').includes('1.1:Liebe'));
	// Switching immediately flushes client-only searches before opening the other workspace.
	menu = await openMenu(page);
	await menu.getByRole('menuitem', { name: 'Standard', exact: true }).click();
	await expect(page.locator('.reader-tile')).toHaveCount(2);
	await expect(page.locator('.reader-tile').first().getByRole('searchbox')).not.toHaveValue(
		'Liebe'
	);
	await page.goto('/notes');
	menu = await openMenu(page);
	await menu.getByRole('menuitem', { name: 'Meine Wortstudie', exact: true }).click();
	await expect(page.locator('.reader-tile')).toHaveCount(4);
	await expect(search).toHaveValue('Liebe');
	await expect(page.locator('.reader-tile').nth(2).getByRole('searchbox')).toHaveValue('Wort');
	// Layout mutations also write the active named workspace, without any explicit save control.
	await page.getByRole('button', { name: 'Kachelanordnung wählen' }).click();
	await page.getByRole('menuitemradio', { name: /Eine Kachel/ }).click();
	await expect(page.locator('.reader-tile')).toHaveCount(1);
	await saveWorkspace(page, 'Zweite Studie');
	await expect(search).toHaveValue('Liebe');
	await page.getByRole('button', { name: 'Kachelanordnung wählen' }).click();
	await page.getByRole('menuitemradio', { name: /Zwei Spalten/ }).click();
	await expect(page.locator('.reader-tile')).toHaveCount(2);
	menu = await openMenu(page);
	await menu.getByRole('menuitem', { name: 'Meine Wortstudie', exact: true }).click();
	await expect(page.locator('.reader-tile')).toHaveCount(1);
	await expect(search).toHaveValue('Liebe');
	await page.goto('/notes');
	await page.getByRole('link', { name: 'Akribos – Startseite' }).click();
	await expect(page.locator('.reader-tile')).toHaveCount(1);
	await expect(search).toHaveValue('Liebe');
	dialog = await manageWorkspace(page, 'Zweite Studie');
	await dialog.getByRole('button', { name: 'Löschen …' }).click();
	await page
		.getByRole('dialog', { name: 'Arbeitsbereich löschen' })
		.getByRole('button', { name: 'Löschen', exact: true })
		.click();
	await expect(page.getByRole('dialog')).not.toBeVisible();
	menu = await openMenu(page);
	await expect(menu.getByRole('menuitem', { name: 'Zweite Studie', exact: true })).toHaveCount(0);
	await page.setViewportSize({ width: 375, height: 812 });
	await expect(menu).toBeInViewport();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('prefetch is read-only and foreign accounts cannot open or modify saved workspaces', async ({
	page,
	browser
}) => {
	await loginReader(page);
	await page.goto('/Joh1');
	const snapshot = { readerState: state, layoutSizes: {} };
	const created = await page.request.post('/api/reader/workspaces', {
		data: { name: 'Privat', snapshot }
	});
	expect(created.status()).toBe(201);
	const { workspace } = await created.json();
	const { id } = workspace;
	// Requesting the opening page without running its form must not change the current preference.
	expect((await page.request.get(`/workspaces/${id}`)).status()).toBe(200);
	await page.goto('/Joh1');
	await expect(page).toHaveURL((url) => url.searchParams.get('layout') !== 'grid-4');
	const duplicate = await page.request.post('/api/reader/workspaces', {
		data: { name: 'privat', snapshot }
	});
	expect(duplicate.status()).toBe(400);
	expect(
		(
			await page.request.patch(`/api/reader/workspaces/${id}`, {
				data: { name: 'Neu', revision: 2 }
			})
		).status()
	).toBe(409);
	expect(
		(
			await page.request.post('/api/reader/workspaces', {
				data: { name: 'Ungültig', snapshot: { readerState: 'layout=bad' } }
			})
		).status()
	).toBe(400);
	expect(
		(
			await page.request.post('/api/reader/workspaces', {
				headers: { origin: 'https://example.invalid' },
				data: { name: 'Cross-Origin', snapshot }
			})
		).status()
	).toBe(403);

	const context = await browser.newContext();
	try {
		const stranger = await context.newPage();
		await stranger.goto('/Joh1');
		await expect(
			stranger.getByRole('button', { name: 'Arbeitsbereiche', exact: true })
		).toHaveCount(0);
		expect((await context.request.get('/api/reader/workspaces')).status()).toBe(401);
		await loginReader(stranger);
		expect((await context.request.get('/api/reader/workspaces')).headers()['cache-control']).toBe(
			'private, no-store'
		);
		expect((await (await context.request.get('/api/reader/workspaces')).json()).workspaces).toEqual(
			[expect.objectContaining({ name: 'Standard', isActive: true })]
		);
		expect((await context.request.get(`/workspaces/${id}`)).status()).toBe(404);
		expect(
			(
				await context.request.post(`/workspaces/${id}`, {
					form: {},
					headers: { origin: new URL(stranger.url()).origin }
				})
			).status()
		).toBe(404);
		expect(
			(
				await context.request.patch(`/api/reader/workspaces/${id}`, {
					data: { name: 'Fremd', revision: 1, snapshot }
				})
			).status()
		).toBe(404);
		expect(
			(
				await context.request.delete(`/api/reader/workspaces/${id}`, { data: { revision: 1 } })
			).status()
		).toBe(404);
	} finally {
		await context.close();
	}
});

test('opening a workspace waits for pending note changes before switching the account view', async ({
	page
}) => {
	await loginReader(page);
	const created = await page.request.post('/api/reader/workspaces', {
		data: { name: 'Zurück zum Studium', snapshot: { readerState: state, layoutSizes: {} } }
	});
	const { workspace } = await created.json();
	await page.goto('/notes');
	await page.getByRole('button', { name: 'Neue Notiz', exact: true }).click();
	await expect(page).toHaveURL(/\/notes\/[0-9a-f-]+(?:\?|$)/);
	const documentId = new URL(page.url()).pathname.split('/').at(-1)!;
	let releaseSave!: () => void;
	const saving = new Promise<void>((resolve) => {
		releaseSave = resolve;
	});
	let saveRequested = false;
	let opened = false;
	await page.route(`**/api/documents/${documentId}`, async (route) => {
		if (route.request().method() === 'PATCH') {
			saveRequested = true;
			await saving;
		}
		await route.continue();
	});
	page.on('request', (request) => {
		if (
			request.method() === 'POST' &&
			new URL(request.url()).pathname === `/workspaces/${workspace.id}`
		)
			opened = true;
	});
	try {
		await page.getByRole('tab', { name: 'Markdown', exact: true }).click();
		await page
			.getByRole('textbox', { name: 'Markdown', exact: true })
			.fill('Dieser Gedanke muss beim Arbeitsbereichswechsel erhalten bleiben.');
		const menu = await openMenu(page);
		await menu.getByRole('menuitem', { name: 'Zurück zum Studium', exact: true }).click();
		await expect.poll(() => saveRequested).toBe(true);
		expect(opened).toBe(false);
		await expect(page).toHaveURL(new RegExp(`/notes/${documentId}`));
		releaseSave();
		await expect(page).toHaveURL(
			(url) => url.pathname === '/Joh3,16' && url.searchParams.get('layout') === 'grid-4'
		);
		expect(opened).toBe(true);
		const { document } = await (await page.request.get(`/api/documents/${documentId}`)).json();
		expect(document.bodyMarkdown).toContain(
			'Dieser Gedanke muss beim Arbeitsbereichswechsel erhalten bleiben.'
		);
	} finally {
		releaseSave();
	}
});

test('creating a workspace flushes the visible passage before copying it', async ({ page }) => {
	await loginReader(page);
	await page.setViewportSize({ width: 900, height: 400 });
	await page.goto(
		'/1Mo1?layout=columns-2&tab=1.1:SEEDDE:A:1Mo1&tab=2.1:SEEDPLAIN:B:Joh3,16&active=1.1&active=2.1&focus=1'
	);
	let releaseReference!: () => void;
	const persisting = new Promise<void>((resolve) => {
		releaseReference = resolve;
	});
	await page.route(
		(url) => url.searchParams.has('/setTabReference'),
		async (route) => {
			await persisting;
			await route.continue();
		}
	);
	try {
		const column = page.locator('.flow-column').first();
		const nextChapter = column.locator('[data-chapter-key="1:2"]');
		await expect(nextChapter).toBeAttached();
		await column.dispatchEvent('pointerdown');
		await column.evaluate(
			(element, top) => {
				element.scrollTop = top;
			},
			await nextChapter.evaluate((element) => (element as HTMLElement).offsetTop)
		);
		const field = page.locator('.reader-tile').first().getByRole('searchbox');
		await expect(field).toHaveValue('1Mo 2,1');
		const creating = saveWorkspace(page, 'Aktuelle Lesestelle');
		await expect(
			page
				.getByRole('dialog', { name: 'Neuer Arbeitsbereich', exact: true })
				.getByRole('button', { name: 'Wird gespeichert …' })
		).toBeVisible();
		releaseReference();
		await creating;
		const menu = await openMenu(page);
		await menu.getByRole('menuitem', { name: 'Aktuelle Lesestelle', exact: true }).click();
		await expect(page).toHaveURL(
			(url) => url.pathname === '/1Mo2,1' && url.searchParams.get('focus') === '1'
		);
		await expect(field).toHaveValue('1Mo 2,1');
		await expect(page.locator('.reader-tile').nth(1).getByRole('searchbox')).toHaveValue(
			'Joh 3,16'
		);
	} finally {
		releaseReference();
	}
});

const singleBibleState = (reference: string, resourceId = 'SEEDDE') =>
	`layout=single&tab=1.1:${resourceId}:A:${reference}&active=1.1&focus=1`;

type WorkspaceSelection = {
	activeSavedWorkspaceId: string;
	activeSavedWorkspaceVersion: number;
	activeSavedWorkspaceContentVersion: number;
};

async function workspaceSelection(page: Page): Promise<WorkspaceSelection> {
	return page.evaluate(async () => {
		const response = await fetch('/api/reader/workspaces');
		if (!response.ok) throw new Error('workspace selection failed');
		return response.json();
	});
}

async function createNamedWorkspace(
	page: Page,
	name: string,
	reference: string,
	resourceId = 'SEEDDE'
) {
	const response = await page.request.post('/api/reader/workspaces', {
		data: {
			name,
			snapshot: { readerState: singleBibleState(reference, resourceId), layoutSizes: {} }
		}
	});
	expect(response.status()).toBe(201);
	return (await response.json()).workspace as { id: string; revision: number };
}

async function expectActiveName(page: Page, name: string) {
	const menu = await openMenu(page);
	await expect(menu.getByRole('menuitem', { name, exact: true })).toHaveAttribute(
		'aria-current',
		'true'
	);
	await expect(menu.locator('[aria-current="true"]')).toHaveCount(1);
	await page.keyboard.press('Escape');
}

async function openNamedWorkspace(page: Page, name: string, path: string) {
	const menu = await openMenu(page);
	await menu.getByRole('menuitem', { name, exact: true }).click();
	await expect(page).toHaveURL((url) => url.pathname === path && url.searchParams.has('layout'));
	await expectActiveName(page, name);
}

test('reading plan jumps align the visible chapter and save the workspace', async ({ page }) => {
	const { userId } = await loginReader(page);
	// Four chapters over three days give day 1 chapter 1 and day 2 chapters 2–3.
	await page.evaluate((owner) => {
		const plan = {
			id: 'genesis',
			name: 'Am Anfang',
			from: 0,
			to: 3,
			amount: 3,
			unit: 'Tage',
			weighted: false,
			start: '2025-01-01',
			done: [],
			selected: 0
		};
		localStorage.setItem(
			`akribos:leseplan-probe:1:${owner}`,
			JSON.stringify({ plans: [plan], active: plan.id })
		);
	}, userId);
	const workspace = await createNamedWorkspace(page, 'Leseplan', '1Mo1');
	await openNamedWorkspace(page, 'Leseplan', '/1Mo1');
	const row = page.getByTestId('reading-plan-row');
	const read = row.getByRole('button', { name: 'Gelesen' });
	const jump = row.getByRole('link', { name: 'Zum Abschnitt' });
	const field = page.getByRole('searchbox', { name: /Bibelstelle oder Suche in/ });
	const firstVisibleVerse = () =>
		page.locator('.flow-column').evaluate((column) => {
			const bounds = column.getBoundingClientRect();
			return [...column.querySelectorAll<HTMLElement>('[data-verse-key]')].find((verse) => {
				const box = verse.getBoundingClientRect();
				return box.bottom > bounds.top + 12 && box.top < bounds.bottom;
			})?.dataset.verseKey;
		});
	await expect(row).toContainText('Lesetag 1');
	await expect.poll(firstVisibleVerse).toBe('1:1:1');
	await read.click();
	await expect(row).toContainText('Lesetag 2');
	await expect(field).toHaveValue('1Mo 1');
	await expect.poll(firstVisibleVerse).toBe('1:1:1');
	const before = await workspaceSelection(page);
	// A second click while navigation is pending must not submit another workspace mutation.
	await jump.dblclick();
	await expect(field).toHaveValue('1Mo 2');
	await expect.poll(firstVisibleVerse).toBe('1:2:1');
	await expect
		.poll(async () => (await workspaceSelection(page)).activeSavedWorkspaceContentVersion)
		.toBeGreaterThan(before.activeSavedWorkspaceContentVersion);
	await expect(read).toHaveCSS('cursor', 'pointer');
	await expect(row.getByText('Weiterlesen')).toHaveCount(0);
	await expect(jump).toHaveCount(0);
	await expect(page.getByRole('alert').filter({ hasText: /Arbeitsbereich/ })).toHaveCount(0);
	await page.goto('/notes');
	await page.getByRole('link', { name: 'Akribos – Startseite' }).click();
	await expect(field).toHaveValue('1Mo 2');
	await expect.poll(firstVisibleVerse).toBe('1:2:1');
	expect((await workspaceSelection(page)).activeSavedWorkspaceId).toBe(workspace.id);
});

test('two devices keep their own active workspace through edits, logo navigation and a new login', async ({
	page,
	browser,
	baseURL
}) => {
	test.setTimeout(60_000);
	await page.setViewportSize({ width: 390, height: 844 });
	const credentials = await loginReader(page);
	await createNamedWorkspace(page, 'Stille Zeit', '1Mo1');
	await createNamedWorkspace(page, 'Research', 'Joh3,16');
	await openNamedWorkspace(page, 'Stille Zeit', '/1Mo1');
	const desktopContext = await browser.newContext({
		baseURL,
		viewport: { width: 1440, height: 1000 }
	});
	try {
		const desktop = await desktopContext.newPage();
		await loginExistingReader(desktop, credentials.email, credentials.password);
		await openNamedWorkspace(desktop, 'Research', '/Joh3,16');
		const desktopSearch = desktop.locator('.reader-tile').first().getByRole('searchbox');
		await desktopSearch.fill('Liebe');
		await desktopSearch.press('Enter');
		await expect(desktop).toHaveURL((url) => url.searchParams.get('search') === '1.1:Liebe');
		await desktop.goto('/notes');
		await page.reload();
		await expectActiveName(page, 'Stille Zeit');
		await expect(page).toHaveURL((url) => url.pathname === '/1Mo1');
		const mobileSearch = page.locator('.reader-tile').first().getByRole('searchbox');
		await mobileSearch.fill('1Mo 2');
		await mobileSearch.press('Enter');
		await expect(page).toHaveURL((url) => url.pathname === '/1Mo2');
		await page.goto('/notes');
		await page.getByRole('link', { name: 'Akribos – Startseite' }).click();
		await expect(page).toHaveURL((url) => url.pathname === '/1Mo2');
		await expectActiveName(page, 'Stille Zeit');
		await desktop.getByRole('link', { name: 'Akribos – Startseite' }).click();
		await expect(desktop).toHaveURL(
			(url) => url.pathname === '/Joh3,16' && url.searchParams.get('search') === '1.1:Liebe'
		);
		await expectActiveName(desktop, 'Research');
		await expect(desktopSearch).toHaveValue('Liebe');

		// The same named contents are shared; only the active selection belongs to this device.
		await openNamedWorkspace(page, 'Research', '/Joh3,16');
		await expect(mobileSearch).toHaveValue('Liebe');
		await openNamedWorkspace(page, 'Stille Zeit', '/1Mo2');
		await expectActiveName(desktop, 'Research');
		const logout = await page.request.post('/logout', {
			form: {},
			headers: { origin: baseURL! }
		});
		expect(logout.ok()).toBe(true);
		await loginExistingReader(page, credentials.email, credentials.password);
		await expectActiveName(page, 'Stille Zeit');
		await page.getByRole('link', { name: 'Akribos – Startseite' }).click();
		await expect(page).toHaveURL((url) => url.pathname === '/1Mo2');
		await expectActiveName(desktop, 'Research');
	} finally {
		await desktopContext.close();
	}
});

test('browser tabs sharing a login retain independent selections and new tabs inherit the last choice', async ({
	page,
	context
}) => {
	test.setTimeout(60_000);
	await loginReader(page);
	await createNamedWorkspace(page, 'Erster', 'Joh1');
	await createNamedWorkspace(page, 'Zweiter', '1Mo1');
	await openNamedWorkspace(page, 'Erster', '/Joh1');
	const first = await workspaceSelection(page);
	const other = await context.newPage();
	const newest = await context.newPage();
	try {
		await other.goto('/');
		await expectActiveName(other, 'Erster');
		await openNamedWorkspace(other, 'Zweiter', '/1Mo1');
		await expectActiveName(page, 'Erster');
		expect((await workspaceSelection(page)).activeSavedWorkspaceVersion).toBe(
			first.activeSavedWorkspaceVersion
		);
		await newest.goto('/');
		await expectActiveName(newest, 'Zweiter');
		await page.reload();
		await expectActiveName(page, 'Erster');
		await page.goto('/notes');
		await page.getByRole('link', { name: 'Akribos – Startseite' }).click();
		await expect(page).toHaveURL((url) => url.pathname === '/Joh1');
		await expectActiveName(page, 'Erster');
		const search = page.locator('.reader-tile').first().getByRole('searchbox');
		await search.fill('Anfang');
		await search.press('Enter');
		await expect(page).toHaveURL((url) => url.searchParams.get('search') === '1.1:Anfang');
		await expect(page.getByRole('alert')).toHaveCount(0);
		await expectActiveName(other, 'Zweiter');
	} finally {
		await other.close();
		await newest.close();
	}
});

test("a full navigation to search uses this browser tab's Bible after another tab changes workspace", async ({
	page,
	context
}) => {
	test.setTimeout(60_000);
	await loginReader(page);
	await createNamedWorkspace(page, 'Studium A', 'Joh1', 'SEEDDE');
	await createNamedWorkspace(page, 'Studium B', 'Joh1', 'SEEDPLAIN');
	await openNamedWorkspace(page, 'Studium A', '/Joh1');
	const other = await context.newPage();
	try {
		await other.goto('/');
		await openNamedWorkspace(other, 'Studium B', '/Joh1');
		await expect(other.locator('.flow-column[data-resource-id="SEEDPLAIN"]')).toBeVisible();

		// A full document request cannot carry the tab header. Hydration must resolve the search's
		// resource selection from this tab, instead of retaining the login session's last choice B.
		await page.goto('/search?q=Anfang');
		await expect(page.locator('[data-bible-id="SEEDDE"]').first()).toBeVisible();
		await expect(page.locator('[data-bible-id="SEEDPLAIN"]')).toHaveCount(0);
		await expectActiveName(page, 'Studium A');
		await expectActiveName(other, 'Studium B');
	} finally {
		await other.close();
	}
});

test('remote saves preserve the local view until the active workspace is explicitly reloaded', async ({
	page,
	browser,
	baseURL
}) => {
	test.setTimeout(60_000);
	const credentials = await loginReader(page);
	const shared = await createNamedWorkspace(page, 'Gemeinsam geöffnet', 'Joh3,16');
	await createNamedWorkspace(page, 'Andere Ansicht', '1Mo1');
	await openNamedWorkspace(page, 'Gemeinsam geöffnet', '/Joh3,16');
	const otherContext = await browser.newContext({ baseURL });
	try {
		const other = await otherContext.newPage();
		await loginExistingReader(other, credentials.email, credentials.password);
		await openNamedWorkspace(other, 'Gemeinsam geöffnet', '/Joh3,16');
		const saved = other.waitForResponse(
			(response) =>
				response.url().endsWith(`/api/reader/workspaces/${shared.id}/view`) &&
				response.request().method() === 'PUT' &&
				!response.request().postDataJSON()?.resume
		);
		const otherSearch = other.locator('.reader-tile').first().getByRole('searchbox');
		await otherSearch.fill('Liebe');
		await otherSearch.press('Enter');
		expect((await saved).status()).toBe(200);
		const localSaved = page.waitForResponse(
			(response) =>
				response.url().endsWith(`/api/reader/workspaces/${shared.id}/view`) &&
				response.status() === 200
		);
		const search = page.locator('.reader-tile').first().getByRole('searchbox');
		await search.fill('Wort');
		await search.press('Enter');
		await localSaved;
		await expect(page.getByRole('alert')).toHaveCount(0);
		await expect(search).toHaveValue('Wort');
		await expect(otherSearch).toHaveValue('Liebe');
		await other.reload();
		await expect(otherSearch).toHaveValue('Liebe');
		await openNamedWorkspace(other, 'Gemeinsam geöffnet', '/Joh3,16');
		await expect(otherSearch).toHaveValue('Wort');
		await expect(search).toHaveValue('Wort');
	} finally {
		await otherContext.close();
	}
});

test('deleting a workspace active on another device gives that device a writable fallback', async ({
	page,
	browser,
	baseURL
}) => {
	test.setTimeout(60_000);
	const credentials = await loginReader(page);
	await createNamedWorkspace(page, 'Bleibt erhalten', '1Mo1');
	const removed = await createNamedWorkspace(page, 'Wird entfernt', 'Joh1');
	await openNamedWorkspace(page, 'Bleibt erhalten', '/1Mo1');
	const otherContext = await browser.newContext({ baseURL });
	try {
		const other = await otherContext.newPage();
		await loginExistingReader(other, credentials.email, credentials.password);
		await openNamedWorkspace(other, 'Wird entfernt', '/Joh1');
		const before = await workspaceSelection(other);
		const deleted = await page.request.delete(`/api/reader/workspaces/${removed.id}`, {
			data: { revision: removed.revision }
		});
		expect(deleted.ok()).toBe(true);
		await other.goto('/');
		const after = await workspaceSelection(other);
		expect(after.activeSavedWorkspaceId).not.toBe(removed.id);
		expect(after.activeSavedWorkspaceVersion).toBeGreaterThan(before.activeSavedWorkspaceVersion);
		const persisted = other.waitForResponse(
			(response) =>
				response.url().endsWith(`/api/reader/workspaces/${after.activeSavedWorkspaceId}/view`) &&
				response.request().method() === 'PUT' &&
				!response.request().postDataJSON()?.resume
		);
		const search = other.locator('.reader-tile').first().getByRole('searchbox');
		await search.fill('Wort');
		await search.press('Enter');
		expect((await persisted).status()).toBe(200);
		await other.goto('/notes');
		await other.getByRole('link', { name: 'Akribos – Startseite' }).click();
		await expect(search).toHaveValue('Wort');
		await expectActiveName(page, 'Bleibt erhalten');
	} finally {
		await otherContext.close();
	}
});

test('a full page exit during scroll restores the bound source tab without changing its independent neighbour', async ({
	page
}) => {
	await loginReader(page);
	await page.setViewportSize({ width: 900, height: 300 });
	const response = await page.request.post('/api/reader/workspaces', {
		data: {
			name: 'Getrennte Stellen',
			snapshot: {
				readerState:
					'layout=columns-2&tab=1.1:SEEDDE:A:1Mo1&tab=2.1:SEEDPLAIN:B:Joh3&active=1.1&active=2.1&focus=1',
				layoutSizes: {}
			}
		}
	});
	expect(response.status()).toBe(201);
	await openNamedWorkspace(page, 'Getrennte Stellen', '/1Mo1');
	await page.route(
		(url) => url.searchParams.has('/setTabReference'),
		(route) => route.abort()
	);
	await page.locator('.flow-column[data-resource-id="SEEDPLAIN"]').evaluate((element) => {
		const verse = element.querySelector<HTMLElement>('[data-verse-key="43:3:16"]');
		if (!verse) throw new Error('missing fixture verse');
		const distance =
			verse.getBoundingClientRect().bottom - element.getBoundingClientRect().top - 22;
		element.dispatchEvent(
			new WheelEvent('wheel', {
				bubbles: true,
				cancelable: true,
				deltaY: distance / 0.55
			})
		);
		element.dispatchEvent(new Event('scroll'));
		// A real document navigation cannot await Svelte's SPA autosave hooks or the 200ms timer.
		window.location.assign('/notes');
	});
	await expect(page).toHaveURL('/notes');
	await page.unrouteAll();
	await page.getByRole('link', { name: 'Akribos – Startseite' }).click();
	await expect(page).toHaveURL(
		(url) => url.pathname === '/Joh3,17' && url.searchParams.get('focus') === '2'
	);
	await expect(page.locator('.reader-tile').first().getByRole('searchbox')).toHaveValue('1Mo 1');
	const source = page.locator('.reader-tile').nth(1).getByRole('searchbox');
	await expect(source).toHaveValue('Joh 3,17');
	// Resuming must retain an owned, writable workspace rather than turn it into a shared URL branch.
	const saved = page.waitForResponse(
		(result) => result.url().includes('/api/reader/workspaces/') && result.url().endsWith('/view')
	);
	await source.fill('Liebe');
	await source.press('Enter');
	expect((await saved).status()).toBe(200);
	await page.goto('/notes');
	await page.getByRole('link', { name: 'Akribos – Startseite' }).click();
	await expect(source).toHaveValue('Liebe');
});

test('a copied URL that changes only a search stays independent of the saved workspace', async ({
	page
}) => {
	await loginReader(page);
	await createNamedWorkspace(page, 'Gespeicherte Ansicht', 'Joh3,16');
	await openNamedWorkspace(page, 'Gespeicherte Ansicht', '/Joh3,16');
	await page.goto(`/Joh3,16?${singleBibleState('Joh3,16')}&search=1.1:Wort`);
	const search = page.locator('.reader-tile').first().getByRole('searchbox');
	await expect(search).toHaveValue('Wort');
	await search.fill('Liebe');
	await search.press('Enter');
	await expect(page).toHaveURL((url) => url.searchParams.get('search') === '1.1:Liebe');
	await page.getByRole('button', { name: 'Kachelanordnung wählen' }).click();
	await page.getByRole('menuitemradio', { name: /Zwei Spalten/ }).click();
	await expect(page.locator('.reader-tile')).toHaveCount(2);
	await page.goto('/notes');
	await openNamedWorkspace(page, 'Gespeicherte Ansicht', '/Joh3,16');
	await expect(page.locator('.reader-tile')).toHaveCount(1);
	await expect(search).toHaveValue('Joh 3,16');
	await expect(page).toHaveURL((url) => !url.searchParams.has('search'));
});

for (const outcome of ['success', 'server error'] as const) {
	test(`a late workspace form ${outcome} does not replace the account after navigation`, async ({
		page
	}) => {
		await loginReader(page);
		await createNamedWorkspace(page, 'Antwort nach Navigation', 'Joh1');
		await openNamedWorkspace(page, 'Antwort nach Navigation', '/Joh1');
		let release!: () => void;
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		let reachedServer = false;
		await page.route(
			(url) => url.searchParams.has('/setLayout'),
			async (route) => {
				const response = await route.fetch();
				reachedServer = true;
				await held;
				if (outcome === 'success') await route.fulfill({ response });
				else
					await route.fulfill({
						status: 503,
						contentType: 'application/json',
						body: JSON.stringify({
							type: 'error',
							status: 503,
							error: { message: 'Verspäteter Testfehler' }
						})
					});
			}
		);
		try {
			await page.getByRole('button', { name: 'Kachelanordnung wählen' }).click();
			await page.getByRole('menuitemradio', { name: /Zwei Spalten/ }).click();
			await expect.poll(() => reachedServer).toBe(true);
			await page.keyboard.press('Escape');
			await page.getByRole('button', { name: 'Konto-Menü' }).click();
			await page.locator('a[role="menuitem"][href="/account"]').click();
			await expect(page).toHaveURL('/account');
			const response = page.waitForResponse((result) =>
				new URL(result.url()).searchParams.has('/setLayout')
			);
			release();
			await response;
			await page.waitForLoadState('networkidle');
			await expect(page).toHaveURL('/account');
			await expect(page.getByLabel('Anzeigename')).toBeVisible();
		} finally {
			release();
		}
	});
}

test('scrolling publishes the exact verse for a new tab while an already open tab stays put', async ({
	page,
	context
}) => {
	await loginReader(page);
	await page.setViewportSize({ width: 900, height: 300 });
	await createNamedWorkspace(page, 'Lesefortschritt', 'Joh3');
	await openNamedWorkspace(page, 'Lesefortschritt', '/Joh3');
	const other = await context.newPage();
	const fresh = await context.newPage();
	try {
		await other.goto('/');
		await expect(other.locator('.reader-tile').first().getByRole('searchbox')).toHaveValue('Joh 3');
		const saved = page.waitForResponse(
			(response) =>
				new URL(response.url()).searchParams.has('/setTabReference') && response.status() === 200
		);
		await page
			.locator('.flow-column')
			.first()
			.evaluate((element) => {
				const verse = element.querySelector<HTMLElement>('[data-verse-key="43:3:16"]')!;
				const distance =
					verse.getBoundingClientRect().bottom - element.getBoundingClientRect().top - 22;
				element.dispatchEvent(
					new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: distance / 0.55 })
				);
				element.dispatchEvent(new Event('scroll'));
			});
		await saved;
		await expect(page.locator('.reader-tile').first().getByRole('searchbox')).toHaveValue(
			'Joh 3,17'
		);
		await expect(other.locator('.reader-tile').first().getByRole('searchbox')).toHaveValue('Joh 3');
		await fresh.goto('/');
		await expect(fresh.locator('.reader-tile').first().getByRole('searchbox')).toHaveValue(
			'Joh 3,17'
		);
		await page.goto('/notes');
		await page.getByRole('link', { name: 'Akribos – Startseite' }).click();
		await expect(page.locator('.reader-tile').first().getByRole('searchbox')).toHaveValue(
			'Joh 3,17'
		);
	} finally {
		await other.close();
		await fresh.close();
	}
});

for (const webLocks of [true, false])
	test(`a duplicated browser tab clones its view and selects independently with Web Locks ${webLocks}`, async ({
		page,
		context
	}) => {
		if (!webLocks)
			await context.addInitScript(() =>
				Object.defineProperty(navigator, 'locks', { value: undefined })
			);
		await loginReader(page);
		await createNamedWorkspace(page, 'Original', 'Joh1');
		await createNamedWorkspace(page, 'Kopie', '1Mo1');
		await openNamedWorkspace(page, 'Original', '/Joh1');
		const opened = context.waitForEvent('page');
		await page.evaluate(() => window.open(location.href, '_blank'));
		const duplicate = await opened;
		try {
			await expectActiveName(duplicate, 'Original');
			await openNamedWorkspace(duplicate, 'Kopie', '/1Mo1');
			await expectActiveName(page, 'Original');
			await page.reload();
			await expectActiveName(page, 'Original');
			await expectActiveName(duplicate, 'Kopie');
		} finally {
			await duplicate.close();
		}
	});

test('a shared same-layout passage remains detached after scrolling and a root visit', async ({
	page
}) => {
	await loginReader(page);
	await createNamedWorkspace(page, 'Eigene Stelle', 'Joh1');
	await openNamedWorkspace(page, 'Eigene Stelle', '/Joh1');
	await page.setViewportSize({ width: 900, height: 300 });
	await page.goto(`/Joh3,16?${singleBibleState('Joh3,16')}`);
	await expect(page.locator('.reader-tile').first().getByRole('searchbox')).toHaveValue('Joh 3,16');
	await page.locator('.flow-column').first().hover();
	await page.mouse.wheel(0, 130);
	await page.getByRole('link', { name: 'Akribos – Startseite' }).click();
	await expect(page).toHaveURL((url) => url.pathname === '/Joh1');
	await expectActiveName(page, 'Eigene Stelle');
});

const linkedPairState = (reference: string) =>
	`layout=columns-2&tab=1.1:SEEDDE:A:${reference}&tab=2.1:SEEDPLAIN:A:${reference}&active=1.1&active=2.1&focus=1`;

async function createLinkedWorkspace(page: Page, name: string, reference: string) {
	const response = await page.request.post('/api/reader/workspaces', {
		data: { name, snapshot: { readerState: linkedPairState(reference), layoutSizes: {} } }
	});
	expect(response.status()).toBe(201);
}

async function readOnToJohn317(page: Page) {
	await page.setViewportSize({ width: 1000, height: 400 });
	const saved = page.waitForResponse(
		(response) =>
			new URL(response.url()).searchParams.has('/setTabReference') && response.status() === 200
	);
	await page.locator('.flow-column').first().hover();
	for (let step = 0; step < 3; step++) await page.mouse.wheel(0, 150);
	await saved;
	await expect(page.locator('.reader-tile').first().getByRole('searchbox')).toHaveValue('Joh 3,17');
}

test('reading progress still reaches a workspace another device rearranged', async ({
	page,
	browser,
	baseURL
}) => {
	test.setTimeout(60_000);
	const credentials = await loginReader(page);
	await createLinkedWorkspace(page, 'Lesung', 'Joh3');
	await createLinkedWorkspace(page, 'Andere', '1Mo1');
	await openNamedWorkspace(page, 'Lesung', '/Joh3');
	const otherContext = await browser.newContext({ baseURL });
	try {
		const other = await otherContext.newPage();
		await loginExistingReader(other, credentials.email, credentials.password);
		await openNamedWorkspace(other, 'Lesung', '/Joh3');
		await other.getByTestId('layout-picker').click();
		await other.getByRole('menuitemradio', { name: /Eine Kachel/ }).click();
		await expect(other).toHaveURL((url) => url.searchParams.get('layout') === 'single');

		await readOnToJohn317(page);
		await openNamedWorkspace(page, 'Andere', '/1Mo1');
		await openNamedWorkspace(page, 'Lesung', '/Joh3,17');
		// The remote arrangement is kept; only the reading position of link group A moved into it.
		expect(new URL(page.url()).searchParams.getAll('tab')).toEqual([
			'1.1:SEEDDE:A:Joh3,17',
			'1.2:SEEDPLAIN:A:Joh3,17'
		]);
	} finally {
		await otherContext.close();
	}
});

test('an already open browser tab follows reading progress after a reload and when shown again', async ({
	page,
	browser,
	baseURL
}) => {
	test.setTimeout(60_000);
	const credentials = await loginReader(page);
	await createLinkedWorkspace(page, 'Unterwegs', 'Joh3');
	const otherContext = await browser.newContext({ baseURL });
	try {
		const other = await otherContext.newPage();
		await loginExistingReader(other, credentials.email, credentials.password);
		await openNamedWorkspace(other, 'Unterwegs', '/Joh3');
		const otherSearch = other.locator('.reader-tile').nth(1).getByRole('searchbox');
		await otherSearch.fill('Liebe');
		await otherSearch.press('Enter');
		await expect(other).toHaveURL((url) => url.searchParams.get('search') === '2.1:Liebe');
		await openNamedWorkspace(page, 'Unterwegs', '/Joh3');

		await readOnToJohn317(page);
		await other.reload();
		await expect(other).toHaveURL((url) => url.pathname === '/Joh3,17');
		await expect(other.locator('.reader-tile').first().getByRole('searchbox')).toHaveValue(
			'Joh 3,17'
		);
		// Only positions follow; this tab's own search stays local.
		expect(new URL(other.url()).searchParams.get('search')).toBe('2.1:Liebe');

		const field = page.locator('.reader-tile').first().getByRole('searchbox');
		const navigated = page.waitForResponse(
			(response) =>
				response.request().method() === 'POST' &&
				[...new URL(response.url()).searchParams.keys()].some((key) => key.startsWith('/')) &&
				response.ok()
		);
		await field.fill('Joh 3,16');
		await field.press('Enter');
		await navigated;
		await expect(page).toHaveURL((url) => url.pathname === '/Joh3,16');
		await other.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
		await expect(other).toHaveURL((url) => url.pathname === '/Joh3,16');
		await expect(other.getByRole('alert')).toHaveCount(0);
	} finally {
		await otherContext.close();
	}
});

test('a stored link group with disagreeing positions still saves reading and survives switching', async ({
	page
}) => {
	test.setTimeout(60_000);
	await loginReader(page);
	await page.setViewportSize({ width: 1400, height: 600 });
	const research = await createNamedWorkspace(page, 'Research', 'Joh3');
	await createNamedWorkspace(page, 'Andere', 'Mt3,12');
	// Written by an earlier version: link group A disagrees, the focused tile shows 1. Mose 1.
	const { db, client } = createDb(
		process.env.E2E_DATABASE_URL ??
			testDatabaseUrl(
				process.env.DATABASE_URL ?? 'postgres://strongs:strongs@localhost:5432/strongs'
			),
		{ max: 1 }
	);
	try {
		await db
			.update(savedReaderWorkspaces)
			.set({
				snapshot: {
					readerState:
						'layout=columns-2&tab=1.1:SEEDDE:A:Joh3&tab=1.2:SEEDPLAIN:C:Joh3&active=1.1&tab=2.1:SEEDCOMMENTARY:A:1Mo1&active=2.1&focus=2',
					layoutSizes: {}
				}
			})
			.where(eq(savedReaderWorkspaces.id, research.id));
	} finally {
		await client.end();
	}
	await openNamedWorkspace(page, 'Andere', '/Mt3,12');
	await openNamedWorkspace(page, 'Research', '/1Mo1');
	expect(new URL(page.url()).searchParams.getAll('tab')).toEqual([
		'1.1:SEEDDE:A:1Mo1',
		'1.2:SEEDPLAIN:C:Joh3',
		'2.1:SEEDCOMMENTARY:A:1Mo1'
	]);

	const field = page.locator('.reader-tile').first().getByRole('searchbox');
	const saved = page.waitForResponse(
		(response) =>
			response.request().method() === 'POST' &&
			[...new URL(response.url()).searchParams.keys()].some((key) => key.startsWith('/')) &&
			response.ok()
	);
	await field.fill('Joh 3,16');
	await field.press('Enter');
	expect(new URL((await saved).url()).searchParams.get('workspaceDetached')).toBeNull();
	await expect(page).toHaveURL((url) => url.pathname === '/Joh3,16');
	await openNamedWorkspace(page, 'Andere', '/Mt3,12');
	await openNamedWorkspace(page, 'Research', '/Joh3,16');
	await page.goto('/');
	await expect(page).toHaveURL((url) => url.pathname === '/Joh3,16');
});
