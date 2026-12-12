import { expect, test, type Page } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { testDatabaseUrl } from '../scripts/lib/test-database.ts';
import { createDb } from '../src/lib/server/db/client.ts';
import { documents, users } from '../src/lib/server/db/schema.ts';
import { hashPassword } from '../src/lib/server/auth/password.ts';
import {
	publishDocument,
	unpublishDocument
} from '../src/lib/server/repositories/document-publications.ts';

test('approved blogs expose only an explicitly chosen share and public tags', async ({
	page,
	browser
}) => {
	const run = crypto.randomUUID();
	const slug = 'blog-' + run;
	const shareSlug = 'link-' + run;
	const password = 'blog-vorschau-passwort';
	const { db, client } = createDb(
		process.env.E2E_DATABASE_URL ??
			testDatabaseUrl(
				process.env.DATABASE_URL ?? 'postgres://strongs:strongs@localhost:5432/strongs'
			)
	);
	const adminPage = await browser.newPage({ baseURL: 'http://localhost:4173' });
	const guest = await browser.newPage({ baseURL: 'http://localhost:4173' });
	async function login(target: Page, email: string) {
		await target.goto('/login?redirectTo=%2Faccount');
		await target.getByLabel('E-Mail-Adresse').fill(email);
		await target.getByRole('button', { name: 'Weiter', exact: true }).click();
		await target.getByLabel('Passwort', { exact: true }).fill(password);
		await target.getByRole('button', { name: 'Anmelden', exact: true }).click();
		await expect(target).toHaveURL(/\/account$/u);
	}
	try {
		const passwordHash = await hashPassword(password);
		const [owner, admin] = await db
			.insert(users)
			.values([
				{
					email: 'blog-' + run + '@example.com',
					displayName: 'Blogautor',
					passwordHash,
					emailVerifiedAt: new Date(),
					tourCompletedAt: new Date()
				},
				{
					email: 'moderation-' + run + '@example.com',
					role: 'admin',
					passwordHash,
					emailVerifiedAt: new Date(),
					tourCompletedAt: new Date()
				}
			])
			.returning();
		const [note] = await db
			.insert(documents)
			.values({
				userId: owner.id,
				kind: 'note',
				title: 'Erster Beitrag',
				bodyHtml: '<p>Abendlicht</p>',
				bodyMarkdown: 'Abendlicht',
				plainText: 'Abendlicht'
			})
			.returning();
		expect(
			(
				await publishDocument(db, owner.id, note.id, {
					slug: shareSlug,
					excerpt: 'Eine Betrachtung',
					visibility: 'unlisted'
				})
			).ok
		).toBe(true);
		await db
			.update(documents)
			.set({
				title: 'Privater neuer Entwurf',
				bodyHtml: '<p>Privater Entwurf</p>',
				plainText: 'Privater Entwurf',
				bodyMarkdown: 'Privater Entwurf'
			})
			.where(eq(documents.id, note.id));
		await login(page, owner.email);
		await page.goto('/notes');
		await page.getByRole('link', { name: 'Mein Blog' }).click();
		await page.getByLabel('Blogname', { exact: true }).fill('Abendlesung');
		await page.getByLabel('Öffentliche Adresse').fill(slug);
		await page
			.getByLabel('Öffentliche Betreiberangaben')
			.fill('Redaktion Beispiel · Musterstraße 1');
		await page.getByLabel('Blogname und Betreiberangaben').check();
		await page.getByRole('button', { name: 'Einstellungen speichern' }).click();
		await expect(page.getByText('Wartet auf Freigabe')).toBeVisible();
		expect((await guest.goto('/blogs/' + slug))?.status()).toBe(404);
		await login(adminPage, admin.email);
		await adminPage.goto('/admin/blogs');
		const moderation = adminPage.locator('section').filter({ hasText: slug });
		await moderation.getByRole('button', { name: 'Blog freigeben' }).click();
		await page.goto('/account/blog');
		await page.getByLabel('Öffentliche Schlagwörter').fill('Hauskreis, Gnade');
		await page.getByLabel('Diese Fassung').check();
		await page.getByRole('button', { name: 'Im Blog veröffentlichen' }).click();
		await expect(page.getByRole('link', { name: 'Blogbeitrag öffnen' })).toBeVisible();
		await guest.goto('/blogs/' + slug + '?q=Abendlicht&tag=Gnade&from=2020-01-01&until=2099-12-31');
		await guest.getByRole('link', { name: 'Erster Beitrag', exact: true }).click();
		await expect(guest.getByText('Abendlicht', { exact: true })).toBeVisible();
		await expect(guest.getByText('Privater Entwurf')).toHaveCount(0);
		await guest.goto('/blogs/' + slug + '?q=Privater');
		await expect(guest.getByText('Keine Beiträge gefunden.')).toBeVisible();
		await guest.goto('/blogs/' + slug + '?from=2025-02-31');
		await expect(guest.getByRole('alert')).toContainText('Datumsbereich');
		await adminPage.goto('/admin/blogs');
		await moderation.getByRole('button', { name: 'Blog sperren' }).click();
		expect((await guest.goto('/blogs/' + slug + '/erster-beitrag'))?.status()).toBe(404);
		expect((await guest.goto('/notes/published/' + shareSlug))?.status()).toBe(200);
		await unpublishDocument(db, owner.id, note.id);
		await moderation.getByRole('button', { name: 'Blog freigeben' }).click();
		expect((await guest.goto('/blogs/' + slug + '/erster-beitrag'))?.status()).toBe(404);
	} finally {
		await adminPage.close();
		await guest.close();
		await client.end();
	}
});
