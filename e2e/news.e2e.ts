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

test('version opens public release history and private notices with explicit read receipts', async ({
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
	const email = 'reader-' + notice + '@example.invalid';
	const guest = await browser.newPage({ baseURL });
	try {
		await db.insert(newsPosts).values([
			{
				id: web,
				releaseKey: 'web:' + web,
				releaseRepo: 'web',
				releaseTag: 'v3.2.1',
				title: 'Akribos Web v3.2.1',
				body: '## Verbesserungen\n\n- **Lesen** mit `Tabs`\n- [Sicher](https://akribos.de/help)\n\n[Unsicher](javascript:alert(1))\n\n<img src=x onerror=alert(1)>'
			},
			{
				id: app,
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
		const mobile = page.locator('#news-' + app);
		await mobile.getByRole('button', { name: 'Als gelesen markieren' }).click();
		await expect(mobile.getByText('Ungelesen')).toHaveCount(0);
		await expect(badge).toHaveAccessibleName(/ungelesene Neuigkeiten/);
		await page.getByRole('button', { name: 'Seite als gelesen markieren' }).click();
		await expect(badge).not.toHaveAccessibleName(/ungelesene Neuigkeiten/);
		await expect(badge.locator('i')).toHaveCount(0);
		await page.reload();
		await expect(page.getByText('Alles gelesen')).toBeVisible();
	} finally {
		await guest.close();
		await db.delete(newsPosts).where(inArray(newsPosts.id, [web, app, notice]));
		await db.delete(users).where(eq(users.email, email));
		await client.end();
	}
});
