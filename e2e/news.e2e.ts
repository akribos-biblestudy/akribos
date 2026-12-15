import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { createDb } from '../src/lib/server/db/client.ts';
import { newsletterDeliveries, newsPosts, users } from '../src/lib/server/db/schema.ts';
import { testDatabaseUrl } from '../scripts/lib/test-database.ts';
import { seedAdminSession, testUserSession } from './lib/admin-session.ts';
import { lastMailLinkTo } from './lib/mail-outbox.ts';

test('admin publication, native read receipt and opt-in newsletter share account state', async ({
	page: admin,
	browser,
	baseURL
}) => {
	test.setTimeout(60_000);
	// This exercises the real worker exclusively in the Playwright server's local mail outbox.
	if (process.env.BREVO_API_KEY) throw new Error('Newsletter E2E requires a local test outbox.');
	const { db, client } = createDb(
		process.env.E2E_DATABASE_URL ??
			testDatabaseUrl(
				process.env.DATABASE_URL ?? 'postgres://strongs:strongs@localhost:5432/strongs'
			)
	);
	const id = randomUUID();
	const email = `news-${id}@example.invalid`;
	const title = `Neu im Reader ${id}`;
	const context = await browser.newContext({ baseURL });
	const reader = await context.newPage();
	const guest = await browser.newPage({ baseURL });
	const headers = { 'x-akribos-app': '1', 'x-akribos-reader-mode': 'local' };
	const appPath = '/api/app/page?path=%2Fnews';
	try {
		await db.insert(users).values({ email, emailVerifiedAt: new Date() });
		await testUserSession(context, email);
		await seedAdminSession(admin.context());
		await admin.goto('/admin/news');
		await admin.getByLabel('Titel', { exact: true }).fill(title);
		await admin.getByLabel('Beitrag', { exact: true }).fill('Eine Mitteilung mit <Klartext>.');
		const preview = admin.locator('#entwurf');
		const mail = preview.frameLocator('iframe[title="E-Mail-Vorschau"]');
		await expect(mail.getByRole('heading', { name: title })).toBeVisible();
		await expect(mail.getByText('Eine Mitteilung mit <Klartext>.')).toBeVisible();
		await preview.getByRole('button', { name: 'Mobil' }).click();
		await expect(preview.locator('iframe')).toHaveClass(/mobile/);
		await preview.getByRole('button', { name: 'Klartext' }).click();
		await expect(preview.locator('pre')).toContainText('Eine Mitteilung mit <Klartext>.');
		await preview.getByRole('button', { name: 'Desktop' }).click();
		await preview.getByRole('button', { name: 'Vorschau vergrößern' }).click();
		const dialog = admin.getByRole('dialog', { name: 'Vergrößerte E-Mail-Vorschau' });
		await expect(dialog.frameLocator('iframe').getByRole('heading', { name: title })).toBeVisible();
		await dialog.getByRole('button', { name: 'Vorschau schließen' }).click();
		await admin.getByRole('button', { name: 'In Web und App veröffentlichen' }).click();
		const post = admin
			.getByRole('article')
			.filter({ has: admin.getByRole('heading', { name: title }) });
		await expect(post).toBeVisible();

		const native = await (await reader.request.get(appPath, { headers })).json();
		const postId = native.data.entries.find((entry: { title: string }) => entry.title === title).id;
		expect(native.data).toMatchObject({
			newsletterSubscribed: false,
			unreadNews: { id: postId, title }
		});
		expect(native.data.entries[0]).toMatchObject({ id: postId, read: false });
		const app = await reader.request.post('/api/app/action?path=%2Fnews&action=read', {
			headers,
			data: { fields: { id: postId } }
		});
		expect(await app.json()).toMatchObject({ type: 'success', data: { ok: true } });
		await reader.goto('/news');
		await expect(
			reader
				.getByRole('article')
				.filter({ hasText: title })
				.getByRole('button', { name: 'Als gelesen markieren' })
		).toHaveCount(0);
		await reader.getByRole('button', { name: 'Newsletter abonnieren' }).click();
		await expect(reader.getByRole('button', { name: 'Newsletter abbestellen' })).toBeVisible();

		await admin.reload();
		const details = post.locator('details').filter({ hasText: 'E-Mail-Vorschau und Versand' });
		if ((await details.getAttribute('open')) === null) await details.locator('summary').click();
		await post.getByRole('checkbox').check();
		await post.getByRole('button', { name: 'Versand starten' }).click();
		await expect
			.poll(
				async () =>
					(
						await db
							.select()
							.from(newsletterDeliveries)
							.where(eq(newsletterDeliveries.postId, postId))
					).filter((row) => row.status === 'sent').length,
				{ timeout: 25_000 }
			)
			.toBe(1);
		const link = await lastMailLinkTo(email);
		expect(new URL(link).pathname).toBe('/newsletter/unsubscribe');
		await guest.goto(link);
		expect(
			(await (await reader.request.get(appPath, { headers })).json()).data.newsletterSubscribed
		).toBe(true);
		await guest.getByRole('button', { name: 'Newsletter abbestellen' }).click();
		await expect(guest.getByRole('status')).toContainText('Abmeldung ist abgeschlossen');
		expect(
			(await (await reader.request.get(appPath, { headers })).json()).data.newsletterSubscribed
		).toBe(false);
		await reader.reload();
		await reader.getByRole('button', { name: 'Newsletter abonnieren' }).click();
		await expect(reader.getByRole('button', { name: 'Newsletter abbestellen' })).toBeVisible();
		await guest.goto(link);
		await guest.getByRole('button', { name: 'Newsletter abbestellen' }).click();
		await expect(guest.getByRole('status')).toContainText('Abmeldung ist abgeschlossen');
		expect(
			(await (await reader.request.get(appPath, { headers })).json()).data.newsletterSubscribed
		).toBe(true);
		expect((await reader.request.get('/admin/news')).status()).toBe(404);
		expect((await (await guest.request.get(appPath, { headers })).json()).type).toBe('redirect');
	} finally {
		await context.close();
		await guest.close();
		await db.delete(newsPosts).where(eq(newsPosts.title, title));
		await db.delete(users).where(eq(users.email, email));
		await client.end();
	}
});

test('only the latest release or notice is unread across the web and native history', async ({
	page,
	browser,
	baseURL
}) => {
	const { db, client } = createDb(
		process.env.E2E_DATABASE_URL ??
			testDatabaseUrl(
				process.env.DATABASE_URL ?? 'postgres://strongs:strongs@localhost:5432/strongs'
			)
	);
	const web = randomUUID();
	const app = randomUUID();
	const notice = randomUUID();
	const older = Array.from({ length: 18 }, (_, i) => ({
		id: randomUUID(),
		title: 'Archiv ' + i,
		body: 'Ein älterer Hinweis',
		publishedAt: new Date('2020-01-01')
	}));
	const email = 'reader-' + notice + '@example.invalid';
	const guest = await browser.newPage({ baseURL });
	try {
		await db.insert(newsPosts).values([
			...older,
			{
				id: web,
				publishedAt: new Date('2025-01-01'),
				releaseKey: 'web:' + web,
				releaseRepo: 'web',
				releaseTag: 'v3.2.1',
				title: 'Akribos Web v3.2.1',
				body: '## Verbesserungen\n\n- **Lesen** mit `Tabs`\n- [Sicher](https://akribos.de/help)\n\n[Unsicher](javascript:alert(1))\n\n<img src=x onerror=alert(1)>'
			},
			{
				id: app,
				publishedAt: new Date('2025-02-01'),
				releaseKey: 'app:' + app,
				releaseRepo: 'app',
				releaseTag: 'v1.2.3',
				title: 'Akribos App v1.2.3',
				body: 'Neu auf dem Smartphone'
			},
			{
				id: notice,
				title: 'Hinweis für angemeldete Konten',
				body: 'Neues Video auf https://akribos.de/help.'
			}
		]);
		await guest.goto('/news');
		await expect(guest.getByRole('heading', { name: 'Änderungshistorie' })).toBeVisible();
		const webArticle = guest.locator('#news-' + web);
		await expect(webArticle.getByRole('heading', { name: 'Verbesserungen' })).toBeVisible();
		await expect(webArticle.locator('li strong')).toHaveText('Lesen');
		await expect(webArticle.locator('code')).toHaveText('Tabs');
		await expect(webArticle.getByRole('link', { name: 'Sicher', exact: true })).toHaveAttribute(
			'href',
			'https://akribos.de/help'
		);
		await expect(webArticle.locator('img,script,iframe,a[href^="javascript:"]')).toHaveCount(0);
		await expect(webArticle.getByRole('link', { name: 'Auf GitHub ansehen' })).toHaveAttribute(
			'href',
			'https://github.com/akribos-biblestudy/akribos/releases/tag/v3.2.1'
		);
		await expect(
			guest.locator('#news-' + app).getByRole('link', { name: 'Auf GitHub ansehen' })
		).toHaveAttribute(
			'href',
			'https://github.com/akribos-biblestudy/akribos-app/releases/tag/v1.2.3'
		);
		await expect(guest.locator('#news-' + notice)).toHaveCount(0);
		await expect(
			guest.getByRole('button', { name: /gelesen markieren|Newsletter abonnieren/ })
		).toHaveCount(0);

		await db
			.insert(users)
			.values({ email, emailVerifiedAt: new Date(), tourCompletedAt: new Date() });
		await testUserSession(page.context(), email);
		await page.setViewportSize({ width: 360, height: 800 });
		await page.goto('/Joh3,16');
		const badge = page.getByRole('link', { name: /Änderungshistorie öffnen/ });
		await expect(badge).toHaveText('v3.2.1');
		for (const width of [1280, 360]) {
			await page.setViewportSize({ width, height: 800 });
			const box = await badge.boundingBox();
			expect(box?.x).toBeLessThan(32);
			expect(box?.x).toBeGreaterThanOrEqual(0);
			expect(box?.y).toBeGreaterThan(740);
		}
		await expect(badge).toHaveAccessibleName(/ungelesene Neuigkeiten/);
		await expect(badge.locator('i')).toBeVisible();
		await expect(page.locator('header a[href^="/news"]')).toHaveCount(0);
		await page.locator('[data-tour-target="user-menu"]').click();
		await expect(page.getByRole('menuitem', { name: 'Neuigkeiten' })).toHaveCount(0);
		await page.keyboard.press('Escape');
		await badge.click();
		await expect(page.getByRole('heading', { name: 'Änderungshistorie' })).toBeVisible();
		await expect(page.locator('#news-' + notice).getByRole('link')).toHaveAttribute(
			'href',
			'https://akribos.de/help'
		);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
			360
		);
		const markRead = page.getByRole('button', { name: /gelesen markieren/i });
		await expect(markRead).toHaveCount(1);
		await expect(page.locator('#news-' + notice).getByText('Ungelesen')).toBeVisible();
		await page.getByRole('link', { name: 'Ältere', exact: true }).click();
		await expect(page.getByText('Seite 2 von 2')).toBeVisible();
		await expect(markRead).toHaveCount(0);
		await expect(badge).toHaveAccessibleName(/ungelesene Neuigkeiten/);
		await page.getByRole('link', { name: 'Zum neuen Beitrag' }).click();
		await page
			.locator('#news-' + notice)
			.getByRole('button', { name: 'Als gelesen markieren' })
			.click();
		await expect(markRead).toHaveCount(0);
		await expect(badge).not.toHaveAccessibleName(/ungelesene Neuigkeiten/);
		await expect(badge.locator('i')).toHaveCount(0);
		await page.reload();
		await expect(page.getByText('Alles gelesen')).toBeVisible();
		const native = await page.request.get('/api/app/page?path=%2Fnews', {
			headers: { 'x-akribos-app': '1', 'x-akribos-reader-mode': 'local' }
		});
		const { data } = await native.json();
		expect(data.unreadNews).toBeNull();
		expect(data.entries).toHaveLength(19);
		expect(data.pageCount).toBe(1);
		expect(
			data.entries.every((entry: { releaseRepo: string | null }) => entry.releaseRepo === null)
		).toBe(true);
		expect(data.entries.every((entry: { read: boolean }) => entry.read)).toBe(true);
	} finally {
		await guest.close();
		await db
			.delete(newsPosts)
			.where(inArray(newsPosts.id, [web, app, notice, ...older.map((post) => post.id)]));
		await db.delete(users).where(eq(users.email, email));
		await client.end();
	}
});

test('native news follow the installed version on each device, including the first bootstrap', async ({
	page
}) => {
	const { db, client } = createDb(
		process.env.E2E_DATABASE_URL ??
			testDatabaseUrl(
				process.env.DATABASE_URL ?? 'postgres://strongs:strongs@localhost:5432/strongs'
			)
	);
	const email = `news-${randomUUID()}@example.invalid`;
	const releases = ['0.9.0', '0.9.1', '1.0.0', '1.0.1', '1.0.2'].map((version, index) => ({
		id: randomUUID(),
		releaseKey: 'app:' + randomUUID(),
		releaseRepo: 'app' as const,
		releaseTag: 'v' + version,
		publishedAt: new Date(Date.now() + index * 1000),
		title: 'App ' + version,
		body: 'Änderungen in ' + version
	}));
	const [legacy, before, , current, next] = releases;
	const web = {
		id: randomUUID(),
		releaseKey: 'web:' + randomUUID(),
		releaseRepo: 'web' as const,
		releaseTag: 'v0.1.0',
		publishedAt: new Date(Date.now() + 10_000),
		title: 'Website',
		body: 'Nur für den Browser'
	};
	const headers = { 'x-akribos-app': '1', 'x-akribos-reader-mode': 'local' };
	const device = (version: string) => ({ ...headers, 'x-akribos-installed-version': version });
	const bootstrap = async (headers: Record<string, string>) =>
		(await (await page.request.get('/api/app/bootstrap', { headers })).json()).data.unreadNews;
	try {
		await db.insert(users).values({ email, emailVerifiedAt: new Date() });
		await db.insert(newsPosts).values([...releases, web]);
		await testUserSession(page.context(), email);
		expect(await bootstrap(headers)).toMatchObject({ id: legacy!.id });
		expect(await bootstrap(device('1.0.1-preview'))).toMatchObject({ id: legacy!.id });
		expect(await bootstrap(device('0.9.1'))).toMatchObject({ id: before!.id });
		const installed = device('1.0.1');
		const response = await page.request.get('/api/app/page', {
			headers: installed,
			params: { path: '/news?entry=' + web.id }
		});
		const { data } = await response.json();
		expect(data.unreadNews).toMatchObject({ id: current!.id });
		expect(data.entries.map((entry: { id: string }) => entry.id)).toEqual(
			releases
				.slice(0, 4)
				.reverse()
				.map(({ id }) => id)
		);
		for (const post of [web, next!, current!]) {
			const action = await page.request.post('/api/app/action?path=%2Fnews&action=read', {
				headers: installed,
				data: { fields: { id: post.id } }
			});
			expect(await action.json()).toMatchObject({ type: 'success', data: { ok: true } });
		}
		expect(await bootstrap(installed)).toBeNull();
		expect(await bootstrap(device('1.0.2'))).toMatchObject({ id: next!.id });
		expect(await bootstrap(device('0.9.1'))).toMatchObject({ id: before!.id });
	} finally {
		await db
			.delete(newsPosts)
			.where(inArray(newsPosts.id, [web.id, ...releases.map(({ id }) => id)]));
		await db.delete(users).where(eq(users.email, email));
		await client.end();
	}
});
