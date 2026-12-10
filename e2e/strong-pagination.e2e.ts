import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { eq, inArray } from 'drizzle-orm';
import { createDb } from '../src/lib/server/db/client.ts';
import {
	lexiconEntries,
	resourceBooks,
	resources,
	users,
	verses,
	verseWords
} from '../src/lib/server/db/schema.ts';
import { refreshStrongStatisticsBlocking } from '../src/lib/server/db/statistics.ts';
import { testDatabaseUrl } from '../scripts/lib/test-database.ts';
import { testUserSession } from './lib/admin-session.ts';

test('Reader lexicon pagination scrolls its own pane to the top', async ({ page }) => {
	const { db, client } = createDb(
		process.env.E2E_DATABASE_URL ??
			testDatabaseUrl(
				process.env.DATABASE_URL ?? 'postgres://strongs:strongs@localhost:5432/strongs'
			)
	);
	const strong = 'G4242';
	const bible = `PAGINATION_BIBLE_${randomUUID()}`;
	const lexiconId = `PAGINATION_LEXICON_${randomUUID()}`;
	const email = `strong-pagination-${randomUUID()}@example.com`;
	try {
		await db.insert(resources).values([
			{
				id: bible,
				kind: 'bible',
				name: 'Testbibel',
				abbrev: 'TB',
				language: 'de',
				status: 'ready',
				isPublic: true,
				hasStrongs: true,
				sortOrder: 99999
			},
			{
				id: lexiconId,
				kind: 'lexicon',
				name: 'Testlexikon',
				abbrev: 'TL',
				language: 'grc',
				status: 'ready',
				isPublic: true,
				sortOrder: 99999
			}
		]);
		await db.insert(resourceBooks).values({
			resourceId: bible,
			bookId: 43,
			chapterCount: 9,
			verseCount: 34
		});
		await db.insert(lexiconEntries).values({
			resourceId: lexiconId,
			strong,
			language: 'grc',
			lemma: 'Testwort',
			definitionHtml: '<p>Beispiel für die Lexikon-Pagination.</p>'
		});
		const rows = await db
			.insert(verses)
			.values(
				Array.from({ length: 34 }, (_, index) => ({
					resourceId: bible,
					bookId: 43,
					chapter: 9,
					verse: index + 1,
					text: 'Testwort',
					segments: [{ kind: 'w' as const, text: 'Testwort', strong }]
				}))
			)
			.returning({ id: verses.id });
		await db.insert(verseWords).values(
			rows.map(({ id }) => ({
				resourceId: bible,
				verseId: id,
				bookId: 43,
				position: 0,
				word: 'Testwort',
				strong
			}))
		);
		await refreshStrongStatisticsBlocking(db);

		await db.insert(users).values({
			email,
			displayName: 'Testperson',
			emailVerifiedAt: new Date(),
			tourCompletedAt: new Date()
		});
		await testUserSession(page.context(), email);
		await page.setViewportSize({ width: 1280, height: 640 });
		await page.goto(
			`/Joh9?layout=columns-2&tab=1.1:${bible}:A:Joh9&tab=2.1:${lexiconId}:A:Joh9&active=1.1&active=2.1&focus=2&lookup=2.1:${strong}&source=2.1:${bible}&sourceRef=2.1:Joh9,1`
		);
		const lexicon = page.locator('.lexicon-tab');
		const pagination = lexicon.getByRole('navigation', { name: 'Fundstellen-Seiten' });
		const next = pagination.getByRole('button', { name: 'Nächste Fundstellenseite' });
		const previous = pagination.getByRole('button', { name: 'Vorherige Fundstellenseite' });
		for (const [button, target, firstVerse] of [
			[next, '2 / 2', 'Joh 9,26'],
			[previous, '1 / 2', 'Joh 9,1']
		] as const) {
			await button.scrollIntoViewIfNeeded();
			expect(await lexicon.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
			await button.click();
			await expect(pagination).toContainText(target);
			await expect(lexicon.locator('.occurrence').first()).toHaveAttribute(
				'data-reference',
				firstVerse
			);
			await expect.poll(() => lexicon.evaluate((element) => element.scrollTop)).toBe(0);
		}
	} finally {
		await db.delete(resources).where(inArray(resources.id, [bible, lexiconId]));
		await db.delete(users).where(eq(users.email, email));
		await refreshStrongStatisticsBlocking(db);
		await client.end();
	}
});
