import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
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
