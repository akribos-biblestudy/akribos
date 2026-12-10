import { expect, test } from '@playwright/test';
import { inArray } from 'drizzle-orm';
import { createDb } from '../src/lib/server/db/client.ts';
import { verses, verseWords } from '../src/lib/server/db/schema.ts';
import { refreshStrongStatisticsBlocking } from '../src/lib/server/db/statistics.ts';
import { testDatabaseUrl } from '../scripts/lib/test-database.ts';

test('Reader lexicon pagination scrolls its own pane to the top', async ({ page }) => {
	const { db, client } = createDb(
		process.env.E2E_DATABASE_URL ??
			testDatabaseUrl(
				process.env.DATABASE_URL ?? 'postgres://strongs:strongs@localhost:5432/strongs'
			)
	);
	const strong = 'G25';
	let insertedIds: number[] = [];
	try {
		const rows = await db
			.insert(verses)
			.values(
				Array.from({ length: 34 }, (_, index) => ({
					resourceId: 'SEEDDE',
					bookId: 43,
					chapter: 9,
					verse: index + 1,
					text: 'Testwort',
					segments: [{ kind: 'w' as const, text: 'Testwort', strong }]
				}))
			)
			.returning({ id: verses.id });
		insertedIds = rows.map(({ id }) => id);
		await db.insert(verseWords).values(
			rows.map(({ id }) => ({
				resourceId: 'SEEDDE',
				verseId: id,
				bookId: 43,
				position: 0,
				word: 'Testwort',
				strong
			}))
		);
		await refreshStrongStatisticsBlocking(db);

		await page.setViewportSize({ width: 1280, height: 640 });
		await page.goto(
			`/Joh3?layout=columns-2&tab=1.1:SEEDDE:A:Joh3&tab=2.1:STRONGS_GREEK:A:Joh3&active=1.1&active=2.1&focus=2&lookup=2.1:${strong}&source=2.1:SEEDDE&sourceRef=2.1:Joh3,16`
		);
		const lexicon = page.locator('.lexicon-tab');
		const pagination = lexicon.getByRole('navigation', { name: 'Fundstellen-Seiten' });
		const next = pagination.getByRole('button', { name: 'Nächste Fundstellenseite' });
		const previous = pagination.getByRole('button', { name: 'Vorherige Fundstellenseite' });
		for (const [button, target, firstVerse] of [
			[next, '2 / 2', 'Joh 9,25'],
			[previous, '1 / 2', 'Joh 3,16']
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
		if (insertedIds.length) await db.delete(verses).where(inArray(verses.id, insertedIds));
		await refreshStrongStatisticsBlocking(db);
		await client.end();
	}
});
