import { testUserSession } from './lib/admin-session.ts';
import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { createDb } from '../src/lib/server/db/client.ts';
import { highlightStyles, users, verseHighlights } from '../src/lib/server/db/schema.ts';
import { testDatabaseUrl } from '../scripts/lib/test-database.ts';

/**
 * The verse menu accepts whole verses and mouse-selected word ranges. Only choosing a swatch
 * saves a highlight. Whole verses apply across translations, excerpts only in their source.
 *
 * Each signed-in reader gets a fresh account without spending the shared email-login quota.
 */

const JOHN_16 = '43:3:16';
const JOHN_17 = '43:3:17';

const test = base.extend<{ reader: { page: Page; userId: string } }>({
	reader: async ({ page, context }, use) => {
		const { client, db } = createDb(databaseUrl(), { max: 1 });
		const email = `e2e-hl-${crypto.randomUUID()}@example.com`;
		try {
			const [account] = await db
				.insert(users)
				.values({
					email,
					displayName: 'E2E',
					emailVerifiedAt: new Date(),
					tourCompletedAt: new Date()
				})
				.returning({ id: users.id });
			await testUserSession(context, email);
			await use({ page, userId: account!.id });
		} finally {
			await db.delete(users).where(eq(users.email, email));
			await client.end();
		}
	}
});

function databaseUrl(): string {
	return (
		process.env.E2E_DATABASE_URL ??
		testDatabaseUrl(process.env.DATABASE_URL ?? 'postgres://strongs:strongs@localhost:5432/strongs')
	);
}

function verse(page: Page, resourceId: string, verseKey: string): Locator {
	return page.locator(
		`.flow-column[data-resource-id="${resourceId}"] [data-verse-key="${verseKey}"]`
	);
}

/** Every run carrying translation-specific highlight ink, tagged words included. */
function markedRuns(page: Page, resourceId: string, verseKey: string): Locator {
	const scope = `.flow-column[data-resource-id="${resourceId}"] [data-verse-key="${verseKey}"]`;
	return page.locator(`${scope} .partial-highlight, ${scope} .has-highlight`);
}

function markerStrokes(
	page: Page,
	resourceId: string,
	verseKey: string,
	kind: 'verse' | 'partial' = 'verse'
): Locator {
	return page.locator(
		`.flow-column[data-resource-id="${resourceId}"] [data-verse-marker-layer] [data-marker-kind="${kind}"][data-marker-verse="${verseKey}"]`
	);
}

/** Geometry-only scenarios can feed the painter directly without registering an account. */
async function paintTestVerse(page: Page, verseKey: string): Promise<Locator> {
	const element = verse(page, 'SEEDDE', verseKey);
	const chapter = page
		.locator('.flow-column[data-resource-id="SEEDDE"] .flow-chapter')
		.filter({ has: page.locator(`[data-verse-key="${verseKey}"]`) });
	await expect(chapter.locator('[data-verse-marker-layer]')).toBeAttached();
	await element.evaluate((marked) => marked.setAttribute('data-verse-marker', '#FFF1C6'));
	await expect(markerStrokes(page, 'SEEDDE', verseKey).first()).toBeVisible();
	return element;
}

const swatches = (page: Page): Locator => page.locator('.swatches .swatch');

/** Opens a verse's own menu, the only place a colour can be picked. */
async function openVerseMenu(page: Page, resourceId: string, verseKey: string): Promise<void> {
	await verse(page, resourceId, verseKey).getByRole('link', { name: /Vers/ }).first().click();
}

test('the verse menu highlights a verse in every translation', async ({ reader }) => {
	const { page } = reader;

	await page.goto('/Joh3');
	await openVerseMenu(page, 'SEEDDE', JOHN_17);

	await expect(swatches(page)).toHaveCount(10);
	await swatches(page).first().click();

	// Verse 17 is one both fixture translations contain, so the colour has to show in both.
	await expect(markerStrokes(page, 'SEEDDE', JOHN_17).first()).toHaveCSS('clip-path', /^path\(/);
	await expect(markerStrokes(page, 'SEEDPLAIN', JOHN_17).first()).toHaveCSS('clip-path', /^path\(/);

	// Survives a reload, not just the optimistic UI update.
	await page.reload();
	const strokes = markerStrokes(page, 'SEEDDE', JOHN_17);
	await expect(strokes.first()).toBeVisible();
	await page.evaluate(() => document.fonts.ready);
	const widths = () =>
		strokes.evaluateAll((bands) => bands.map((band) => band.getBoundingClientRect().width));
	const desktopWidths = await widths();
	await page.setViewportSize({ width: 390, height: 850 });
	await expect
		.poll(async () => {
			const mobileWidths = await widths();
			return mobileWidths.length > 0 && mobileWidths.join(',') !== desktopWidths.join(',');
		})
		.toBe(true);
});

test('picking the active colour again clears the verse', async ({ reader }) => {
	const { page } = reader;

	await page.goto('/Joh3');
	await openVerseMenu(page, 'SEEDDE', JOHN_17);
	await swatches(page).first().click();
	await expect(markerStrokes(page, 'SEEDDE', JOHN_17).first()).toBeVisible();

	await openVerseMenu(page, 'SEEDDE', JOHN_17);
	await expect(swatches(page).first()).toHaveAttribute('aria-checked', 'true');
	await swatches(page).first().click();

	await expect(markerStrokes(page, 'SEEDDE', JOHN_17)).toHaveCount(0);
	await page.reload();
	await expect(markerStrokes(page, 'SEEDDE', JOHN_17)).toHaveCount(0);
});

test('a whole-verse stroke continues behind the raised footnote marker', async ({ page }) => {
	await page.setViewportSize({ width: 1200, height: 750 });
	await page.goto('/Joh3?layout=single&tab=1.1:SEEDDE:A:Joh3&active=1.1&focus=1');

	const markedVerse = await paintTestVerse(page, JOHN_16);
	const star = markedVerse.locator('.footnote-marker');
	await expect(star).toHaveText('*');
	await expect
		.poll(() =>
			star.evaluate((element) => {
				const range = document.createRange();
				range.selectNodeContents(element);
				const glyph = range.getBoundingClientRect();
				const x = glyph.left + glyph.width / 2;
				const y = glyph.top + glyph.height * 0.4;
				const context = document.createElement('canvas').getContext('2d')!;
				const strokes = element
					.closest('.flow-chapter')!
					.querySelectorAll<HTMLElement>('[data-marker-verse="43:3:16"]');
				return [...strokes].some((stroke) => {
					const box = stroke.getBoundingClientRect();
					const path = new Path2D(stroke.style.clipPath.slice(6, -2));
					return context.isPointInPath(path, x - box.left, y - box.top);
				});
			})
		)
		.toBe(true);
	await star.click();
	await expect(page.getByRole('note')).toContainText('so sehr');
});

test('a verse stroke follows the text when the previous chapter is prepended', async ({ page }) => {
	const verseKey = '1:2:1';
	await page.setViewportSize({ width: 900, height: 300 });
	await page.goto('/1Mo2?layout=single&tab=1.1:SEEDDE:A:1Mo2&active=1.1&focus=1');
	const markedVerse = await paintTestVerse(page, verseKey);

	const column = page.locator('.flow-column[data-resource-id="SEEDDE"]');
	const chapter = column.locator('[data-chapter-key="1:2"]');
	const offset = () =>
		markedVerse.evaluate((element) => {
			const lead = element.querySelector('.verse-text')!;
			const text = document.createTreeWalker(lead, NodeFilter.SHOW_TEXT).nextNode()!;
			const range = document.createRange();
			range.selectNodeContents(text);
			const stroke = element
				.closest('.flow-chapter')!
				.querySelector('[data-marker-verse="1:2:1"]')!;
			return range.getBoundingClientRect().top - stroke.getBoundingClientRect().top;
		});
	await page.evaluate(() => document.fonts.ready);
	await expect(chapter).toHaveCSS('padding-top', '16.8px');
	await expect.poll(offset).toBeCloseTo(0, 1);
	// Reproduce just the chapter insertion, without a scroll or a font load triggering a repaint.
	await chapter.evaluate((element) => {
		const previous = document.createElement('section');
		previous.className = element.className;
		element.before(previous);
	});
	await expect(chapter).toHaveCSS('padding-top', '24px');
	await expect.poll(offset).toBeCloseTo(0, 1);
});

function word(page: Page, verseKey: string, index: number, resource = 'SEEDDE') {
	// Punctuation following a Strong button can share its word index.
	return verse(page, resource, verseKey).locator(`[data-reader-word="${index}"]`).first();
}

async function dragToWord(page: Page, target: Locator) {
	await page.mouse.down();
	const box = (await target.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 });
	await page.mouse.up();
}

async function pickColour(page: Page, action: 'setHighlight' | 'removeHighlight', index = 0) {
	const swatch = swatches(page).nth(index);
	await expect(swatch).toHaveAttribute('aria-checked', String(action === 'removeHighlight'));
	// Ink updates optimistically. Wait for the real action before testing persistence on reload.
	const saved = page.waitForResponse(
		(response) =>
			response.request().method() === 'POST' &&
			new URL(response.url()).searchParams.has('/' + action)
	);
	await swatch.click();
	expect((await saved).ok()).toBe(true);
	await expect(page.locator('[data-passage-grip]')).toHaveCount(0);
}

test('dragging across a wrapped verse opens the word menu without saving a colour', async ({
	reader
}) => {
	const { page } = reader;
	await page.setViewportSize({ width: 1000, height: 750 });
	await page.goto('/Joh3');
	await page.evaluate(() => document.fonts.ready);
	const target = verse(page, 'SEEDDE', JOHN_16);
	await target.hover();
	const start = await word(page, JOHN_16, 1).boundingBox();
	const end = await target.locator('[data-reader-word]').last().boundingBox();
	expect(end!.y).toBeGreaterThan(start!.y);
	await page.mouse.move(start!.x + start!.width / 2, start!.y + start!.height / 2);
	await page.mouse.down();
	await page.mouse.move(end!.x + end!.width / 2, end!.y + end!.height / 2, { steps: 10 });
	await page.mouse.up();
	await expect(
		page.getByRole('menu', { name: 'Vers Johannes 3,16 (Auszug)', exact: true })
	).toBeVisible();
	await expect(markerStrokes(page, 'SEEDDE', JOHN_16)).toHaveCount(0);
});

test('dragging Strong words snaps to words, grips extend the excerpt and the same colour removes it', async ({
	reader
}) => {
	const { page } = reader;
	await page.goto('/Joh3');
	await page.evaluate(() => document.fonts.ready);
	const menu = page.getByRole('menu', { name: 'Vers Johannes 3,16 (Auszug)', exact: true });
	const world = word(page, JOHN_16, 5);
	const loved = word(page, JOHN_16, 6);
	await expect(world).toHaveText('Welt');
	await expect(loved).toHaveAttribute('data-strong', 'G25');
	await world.hover();
	await dragToWord(page, loved);
	await expect(menu).toBeVisible();
	await expect(markedRuns(page, 'SEEDDE', JOHN_16)).toHaveCount(0);
	await expect(page.locator('[data-passage-grip="end"]')).toBeVisible();

	// The handle is the round knob above the start of the selected word.
	const start = (await page.locator('[data-passage-grip="start"]').boundingBox())!;
	await page.mouse.move(start.x + start.width / 2, start.y - 6);
	await dragToWord(page, word(page, JOHN_16, 3));
	await expect(menu).toBeVisible();
	await pickColour(page, 'setHighlight');
	await page.reload();
	await expect(markerStrokes(page, 'SEEDDE', JOHN_16, 'partial').first()).toBeVisible();
	// Only “Gott die Welt geliebt” belongs to the adjusted excerpt, including plain “die”.
	for (const index of [3, 4, 5, 6]) {
		await expect(word(page, JOHN_16, index)).toHaveAttribute('data-verse-marker-run', '#FFF1C6');
	}
	for (const index of [2, 7]) {
		await expect(word(page, JOHN_16, index)).not.toHaveAttribute('data-verse-marker-run', /.+/);
	}
	await expect(markedRuns(page, 'SEEDPLAIN', JOHN_16)).toHaveCount(0);
	await expect(markerStrokes(page, 'SEEDDE', JOHN_16)).toHaveCount(0);

	// A backwards selection must address exactly the same stored range.
	await loved.hover();
	await dragToWord(page, word(page, JOHN_16, 3));
	await expect(menu).toBeVisible();
	await pickColour(page, 'removeHighlight');
	await page.reload();
	await expect(loved).toBeVisible();
	await expect(markedRuns(page, 'SEEDDE', JOHN_16)).toHaveCount(0);
	await loved.click();
	await expect(page.getByLabel('Lexikoneintrag in Strong')).toContainText('ἀγαπάω');
	await expect(page.locator('[data-passage-grip]')).toHaveCount(0);
});

test('holding a word selects whole verses, extends only to neighbours and clears across translations', async ({
	reader
}) => {
	const { page } = reader;
	await page.goto('/Joh3');
	const single = page.getByRole('menu', { name: 'Vers Johannes 3,16', exact: true });
	const pair = page.getByRole('menu', { name: 'Vers Johannes 3,16-17', exact: true });
	async function holdFirstVerse() {
		await word(page, JOHN_16, 1, 'SEEDPLAIN').hover();
		await page.mouse.down();
		await expect(page.locator('[data-passage-grip="start"]')).toBeVisible();
		await page.mouse.up();
		await expect(single).toBeVisible();
	}
	await holdFirstVerse();
	// Only the plain seed contains a third verse. Skipping verse 17 resets the selection.
	await word(page, '43:3:18', 0, 'SEEDPLAIN').click();
	await expect(single).toBeHidden();
	await expect(page.locator('[data-passage-grip]')).toHaveCount(0);

	for (const action of ['setHighlight', 'removeHighlight'] as const) {
		await holdFirstVerse();
		await word(page, JOHN_17, 0, 'SEEDPLAIN').click();
		await expect(pair).toBeVisible();
		await pickColour(page, action);
		await page.reload();
		for (const resource of ['SEEDDE', 'SEEDPLAIN']) {
			for (const key of [JOHN_16, JOHN_17]) {
				await expect(verse(page, resource, key)).toBeVisible();
				const strokes = markerStrokes(page, resource, key);
				if (action === 'setHighlight') await expect(strokes.first()).toBeVisible();
				else await expect(strokes).toHaveCount(0);
				await expect(markedRuns(page, resource, key)).toHaveCount(0);
			}
		}
		await expect(markerStrokes(page, 'SEEDPLAIN', '43:3:18')).toHaveCount(0);
	}
});

async function holdMarkedWord(page: Page, target: Locator, reference: string) {
	await page.evaluate(() => document.fonts.ready);
	await target.hover();
	await page.mouse.down();
	await expect(page.locator('[data-passage-grip="start"]')).toBeVisible();
	await page.mouse.up();
	await expect(
		page.getByRole('menu', { name: `Vers Johannes ${reference} (Auszug)`, exact: true })
	).toBeVisible();
	await expect(swatches(page).and(page.locator('[aria-checked=true]'))).toHaveCount(1);
}

async function expectGrip(page: Page, edge: 'start' | 'end', verseKey: string, index: number) {
	const grip = page.locator(`[data-passage-grip="${edge}"]`);
	await expect(grip).toBeVisible();
	const marker = (await grip.boundingBox())!;
	// A Strong button and its punctuation may be separate pieces of the same word.
	const pieces = verse(page, 'SEEDDE', verseKey).locator(`[data-reader-word="${index}"]`);
	const box = (await (edge === 'start' ? pieces.first() : pieces.last()).boundingBox())!;
	const x = edge === 'start' ? box.x : box.x + box.width;
	expect(Math.abs(marker.x + marker.width / 2 - x)).toBeLessThan(1);
	expect(Math.abs(marker.y - box.y)).toBeLessThan(1);
}

test('marking the whole verse in the same colour replaces the excerpt', async ({ reader }) => {
	const { page } = reader;
	await page.goto('/Joh3');
	await page.evaluate(() => document.fonts.ready);
	const loved = word(page, JOHN_16, 6);
	await word(page, JOHN_16, 4).hover();
	await dragToWord(page, loved);
	await pickColour(page, 'setHighlight', 1);
	await expect(loved).toHaveAttribute('data-verse-marker-run', '#D6EDCF');

	await openVerseMenu(page, 'SEEDDE', JOHN_16);
	await pickColour(page, 'setHighlight', 1);
	async function expectWholeVerseOnly() {
		for (const resource of ['SEEDDE', 'SEEDPLAIN']) {
			await expect(verse(page, resource, JOHN_16)).toHaveAttribute('data-verse-marker', '#D6EDCF');
			await expect(markedRuns(page, resource, JOHN_16)).toHaveCount(0);
			await expect(markerStrokes(page, resource, JOHN_16, 'partial')).toHaveCount(0);
		}
	}
	await expectWholeVerseOnly();
	await page.reload();
	await expectWholeVerseOnly();

	// Removing the full mark must not reveal the earlier green excerpt.
	await openVerseMenu(page, 'SEEDDE', JOHN_16);
	await pickColour(page, 'removeHighlight', 1);
	await page.reload();
	await expect(loved).toBeVisible();
	await expect(verse(page, 'SEEDDE', JOHN_16)).not.toHaveAttribute('data-verse-marker', /.+/);
	await expect(markedRuns(page, 'SEEDDE', JOHN_16)).toHaveCount(0);
});

test('three yellow words split a red verse into separate ends and leave a gap when removed', async ({
	reader
}) => {
	const { page } = reader;
	await page.goto('/Joh3');
	await page.evaluate(() => document.fonts.ready);
	const row = verse(page, 'SEEDDE', JOHN_16);
	const last = Number(
		await row.locator('[data-reader-word]').last().getAttribute('data-reader-word')
	);
	const red = '#F8C2C2';
	const yellow = '#FFF1C6';
	await openVerseMenu(page, 'SEEDDE', JOHN_16);
	await pickColour(page, 'setHighlight', 3);
	await expect(row).toHaveAttribute('data-verse-marker', red);

	// Overwrite exactly “die Welt geliebt”, ending on a Strong word.
	const loved = word(page, JOHN_16, 6);
	await expect(loved).toHaveAttribute('data-strong', 'G25');
	await word(page, JOHN_16, 4).hover();
	await dragToWord(page, loved);
	await pickColour(page, 'setHighlight', 0);
	async function expectSplit(middle: string | null) {
		await expect(row).not.toHaveAttribute('data-verse-marker', /.+/);
		await expect(markerStrokes(page, 'SEEDDE', JOHN_16)).toHaveCount(0);
		for (let i = 0; i <= last; i++) {
			const run = word(page, JOHN_16, i);
			const colour = i >= 4 && i <= 6 ? middle : red;
			if (colour) await expect(run).toHaveAttribute('data-verse-marker-run', colour);
			else await expect(run).not.toHaveAttribute('data-verse-marker-run', /.+/);
		}
	}
	await expectSplit(yellow);
	await page.reload();
	await expectSplit(yellow);

	// Holding each remaining red mark must stop at its own boundaries.
	for (const [start, end] of [
		[0, 3],
		[7, last]
	] as const) {
		await holdMarkedWord(page, word(page, JOHN_16, end), '3,16');
		await expectGrip(page, 'start', JOHN_16, start);
		await expectGrip(page, 'end', JOHN_16, end);
		await expect(swatches(page).nth(3)).toHaveAttribute('aria-checked', 'true');
		await page.keyboard.press('Escape');
		await expect(page.locator('[data-passage-grip]')).toHaveCount(0);
	}
	await holdMarkedWord(page, loved, '3,16');
	await expectGrip(page, 'start', JOHN_16, 4);
	await expectGrip(page, 'end', JOHN_16, 6);
	await pickColour(page, 'removeHighlight', 0);
	await expectSplit(null);
	await page.reload();
	await expectSplit(null);
});

test('holding the second verse of a saved excerpt restores both original word boundaries', async ({
	reader
}) => {
	const { page } = reader;
	await page.goto('/Joh3');
	await page.evaluate(() => document.fonts.ready);
	// “seinen” in verse 16 through “Sohn” in verse 17.
	await word(page, JOHN_16, 10).hover();
	await dragToWord(page, word(page, JOHN_17, 4));
	await pickColour(page, 'setHighlight');
	await page.reload();
	const god = word(page, JOHN_17, 1);
	await expect(god).toHaveAttribute('data-verse-marker-run', '#FFF1C6');
	await holdMarkedWord(page, god, '3,16-17');
	await expectGrip(page, 'start', JOHN_16, 10);
	await expectGrip(page, 'end', JOHN_17, 4);
	await pickColour(page, 'removeHighlight');
	await page.reload();
	for (const key of [JOHN_16, JOHN_17]) {
		await expect(verse(page, 'SEEDDE', key)).toBeVisible();
		await expect(markedRuns(page, 'SEEDDE', key)).toHaveCount(0);
		await expect(markerStrokes(page, 'SEEDDE', key)).toHaveCount(0);
	}
});

test('a horizontal grip drag stays on the same line and copying uses the excerpt after editing', async ({
	page,
	context
}) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.goto('/Joh3?layout=single&tab=1.1:SEEDPLAIN:A:Joh3&active=1.1&focus=1');
	await page.evaluate(() => document.fonts.ready);
	const plain = (i: number) => word(page, JOHN_16, i, 'SEEDPLAIN');
	await plain(5).hover();
	await page.evaluate(() => {
		const field = document.createElement('input');
		field.value = 'Test';
		document.body.append(field);
		field.focus({ preventScroll: true });
		field.select();
	});
	await dragToWord(page, plain(6));
	const grip = page.locator('[data-passage-grip="start"]');
	await expect(grip).toBeVisible();
	const start = (await grip.boundingBox())!;
	const dest = (await plain(3).boundingBox())!;
	await page.mouse.move(start.x + 1, start.y - 6);
	await page.mouse.down();
	await page.mouse.move(dest.x + dest.width / 2, start.y - 6, { steps: 10 });
	await page.mouse.up();
	await page.keyboard.press('Control+c');
	expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('hat Gott die Welt');
});

test('a legacy exact full range still removes the original translation-specific entry', async ({
	reader
}) => {
	const { page, userId } = reader;
	await page.goto('/Joh3');
	const last = verse(page, 'SEEDDE', JOHN_17).locator('[data-reader-word]').last();
	const endWord = Number(await last.getAttribute('data-reader-word'));
	const { client, db } = createDb(databaseUrl(), { max: 1 });
	try {
		const [style] = await db
			.insert(highlightStyles)
			.values({ userId, color: '#123456' })
			.returning();
		await db.insert(verseHighlights).values({
			userId,
			styleId: style!.id,
			bookId: 43,
			chapter: 3,
			verse: 16,
			endVerse: 17,
			resourceId: 'SEEDDE',
			startWord: 0,
			endWord
		});
		await page.reload();
		await expect(markedRuns(page, 'SEEDDE', JOHN_17).first()).toBeVisible();
		await word(page, JOHN_16, 0).hover();
		await dragToWord(page, last);
		await expect(
			page.getByRole('menu', { name: 'Vers Johannes 3,16-17', exact: true })
		).toBeVisible();
		const active = swatches(page).and(page.locator('[aria-checked=true]'));
		await expect(active).toHaveCount(1);
		await active.click();
		await expect
			.poll(
				async () =>
					(await db.select().from(verseHighlights).where(eq(verseHighlights.userId, userId))).length
			)
			.toEqual(0);
	} finally {
		await client.end();
	}
});

test('a stored word range is still painted, in its own translation only', async ({ reader }) => {
	const { page, userId } = reader;
	await page.setViewportSize({ width: 1200, height: 750 });

	const { client, db } = createDb(databaseUrl(), { max: 1 });
	try {
		const [style] = await db
			.insert(highlightStyles)
			.values({ userId, color: '#123456' })
			.returning();

		// "geliebt" and "er seinen" are separate ranges, even though they share a color.
		const highlight = {
			userId,
			styleId: style!.id,
			bookId: 43,
			chapter: 3,
			verse: 16,
			endVerse: 16,
			resourceId: 'SEEDDE'
		};
		await db.insert(verseHighlights).values([
			{ ...highlight, startWord: 6, endWord: 6 },
			{ ...highlight, startWord: 9, endWord: 10 }
		]);
	} finally {
		await client.end();
	}

	await page.goto('/Joh3');
	const marked = markedRuns(page, 'SEEDDE', JOHN_16);
	await expect(marked.first()).toHaveAttribute('data-verse-marker-run', '#123456');
	await expect(verse(page, 'SEEDDE', JOHN_16).locator('.footnote-marker')).toHaveAttribute(
		'data-verse-marker-run',
		'#123456'
	);
	await expect(markerStrokes(page, 'SEEDDE', JOHN_16, 'partial')).toHaveCount(2);
	expect(await marked.evaluateAll((els) => els.map((el) => el.textContent).join(''))).toBe(
		'geliebter seinen'
	);
	await expect(markedRuns(page, 'SEEDPLAIN', JOHN_16)).toHaveCount(0);
	await expect(markerStrokes(page, 'SEEDPLAIN', JOHN_16, 'partial')).toHaveCount(0);
});

test('a stored section spanning two verses is still painted across both', async ({ reader }) => {
	const { page, userId } = reader;

	const { client, db } = createDb(databaseUrl(), { max: 1 });
	try {
		const [style] = await db
			.insert(highlightStyles)
			.values({ userId, color: '#123456' })
			.returning();

		// From "seinen" in verse 16 through "Sohn" in verse 17: two endpoints, spread over the verses
		// in between at render time.
		await db.insert(verseHighlights).values({
			userId,
			styleId: style!.id,
			bookId: 43,
			chapter: 3,
			verse: 16,
			endVerse: 17,
			resourceId: 'SEEDDE',
			startWord: 10,
			endWord: 4
		});
	} finally {
		await client.end();
	}

	await page.goto('/Joh3');
	const first = await markedRuns(page, 'SEEDDE', JOHN_16).evaluateAll((els) =>
		els.map((el) => el.textContent).join('')
	);
	const second = await markedRuns(page, 'SEEDDE', JOHN_17).evaluateAll((els) =>
		els.map((el) => el.textContent).join('')
	);

	// Verse 16 from "seinen" to its end, verse 17 from its start through "Sohn".
	expect(first).toContain('seinen');
	expect(first).toContain('gab');
	expect(first).not.toContain('daß');
	expect(second).toContain('Denn');
	expect(second).toContain('Sohn');
	expect(second).not.toContain('richten');
});

/**
 * Perceptual lightness (0 dark, 1 light) of a computed `color` value, whichever notation the browser
 * serialized it in — recent Chromium reports `oklch(L C H)` for colors declared via modern CSS color
 * functions, where `L` already is that lightness, rather than `rgb(r g b)`.
 */
function lightness(color: string): number {
	const oklch = /^oklch\(([\d.]+)/.exec(color);
	if (oklch) return Number(oklch[1]);
	const [r, g, b] = color
		.match(/\d+/g)!
		.slice(0, 3)
		.map((value) => Number(value) / 255);
	return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

test('marker fills follow the color scheme while verse text retains the theme ink', async ({
	reader
}) => {
	const { page, userId } = reader;

	const { client, db } = createDb(databaseUrl(), { max: 1 });
	try {
		const [style] = await db
			.insert(highlightStyles)
			.values({ userId, color: '#fff1c6' })
			.returning();

		// One of each kind: a word range in verse 16, a whole verse in 17.
		await db.insert(verseHighlights).values([
			{
				userId,
				styleId: style!.id,
				bookId: 43,
				chapter: 3,
				verse: 16,
				endVerse: 16,
				resourceId: 'SEEDDE',
				startWord: 9,
				endWord: 10
			},
			{ userId, styleId: style!.id, bookId: 43, chapter: 3, verse: 17, endVerse: 17 }
		]);
	} finally {
		await client.end();
	}

	await page.goto('/Joh3');
	const marked = markedRuns(page, 'SEEDDE', JOHN_16).first();
	const wholeVerse = verse(page, 'SEEDDE', JOHN_17);
	const partialStroke = markerStrokes(page, 'SEEDDE', JOHN_16, 'partial').first();
	const wholeStroke = markerStrokes(page, 'SEEDDE', JOHN_17).first();
	await expect(partialStroke).toHaveCSS('background-color', /rgba\(.+, 0\.69\)/);
	await expect(wholeStroke).toHaveCSS('background-color', /rgba\(.+, 0\.69\)/);

	await page.getByRole('button', { name: 'Dunkles Design' }).click();

	await expect(partialStroke).toHaveCSS('background-color', /rgba\(.+, 0\.39\)/);
	await expect(wholeStroke).toHaveCSS('background-color', /rgba\(.+, 0\.39\)/);
	const bodyColor = await page.evaluate(() => getComputedStyle(document.body).color);
	expect(lightness(bodyColor)).toBeGreaterThan(0.7);
	expect(lightness(await marked.evaluate((el) => getComputedStyle(el).color))).toBeGreaterThan(0.7);
	expect(lightness(await wholeVerse.evaluate((el) => getComputedStyle(el).color))).toBeGreaterThan(
		0.7
	);
});

test('a whole-verse highlight created before sections existed keeps applying to every translation', async ({
	reader
}) => {
	const { page, userId } = reader;

	const { client, db } = createDb(databaseUrl(), { max: 1 });
	try {
		const [style] = await db
			.insert(highlightStyles)
			.values({ userId, color: '#123456' })
			.returning();

		// The exact shape every highlight had before word ranges and sections existed: no resource, no
		// word range, and `end_verse` equal to the verse — which is what the migration backfilled.
		await db.insert(verseHighlights).values({
			userId,
			styleId: style!.id,
			bookId: 43,
			chapter: 3,
			verse: 17,
			endVerse: 17
		});
	} finally {
		await client.end();
	}

	await page.goto('/Joh3');
	await expect(verse(page, 'SEEDDE', JOHN_17)).toHaveAttribute('data-verse-marker', '#123456');
	await expect(verse(page, 'SEEDPLAIN', JOHN_17)).toHaveAttribute('data-verse-marker', '#123456');
	await expect(markerStrokes(page, 'SEEDDE', JOHN_17).first()).toBeVisible();
	await expect(markerStrokes(page, 'SEEDPLAIN', JOHN_17).first()).toBeVisible();

	await page.screenshot({
		path: 'docs/screenshots/issue-128-legacy-highlight-all-columns.png'
	});
});
