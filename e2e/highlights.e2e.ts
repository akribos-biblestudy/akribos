import { registerWithPassword } from './lib/auth.ts';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { createDb } from '../src/lib/server/db/client.ts';
import { highlightStyles, users, verseHighlights } from '../src/lib/server/db/schema.ts';
import { testDatabaseUrl } from '../scripts/lib/test-database.ts';

/**
 * Marking verses from a verse number's menu, which is the only way to do it: selecting text marks
 * nothing, and there is no gesture that produces a highlight.
 *
 * The stored shape still supports a word range inside one translation and a section spanning several
 * verses (see `verseHighlights` in `src/lib/server/db/schema.ts`). Nothing writes those any more, but
 * highlights written while a selection UI existed are still displayed, which the tests below cover by
 * inserting them directly.
 *
 * Each test registers its own account, the same way `account.e2e.ts` does, so concurrent tests never
 * race over the same user's highlight rows.
 */

function uniqueEmail(): string {
	return `e2e-hl-${Math.random().toString(36).slice(2, 10)}@example.com`;
}

const PASSWORD = 'ein-sicheres-passwort';
const JOHN_16 = '43:3:16';
const JOHN_17 = '43:3:17';

async function register(page: Page, email: string): Promise<void> {
	await registerWithPassword(page, email, PASSWORD, 'E2E');

	// The product tour auto-opens the first time a fresh account visits the reader and sits on top of
	// the verse text and verse numbers these tests use. Marking it done is the same request the tour
	// makes when it is closed.
	await page.evaluate(() => fetch('/api/tour', { method: 'POST' }));
}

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
		`.flow-column[data-resource-id="${resourceId}"] [data-verse-marker-layer] > span[data-marker-kind="${kind}"][data-marker-verse="${verseKey}"]`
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

/** The id of the account that just registered, for tests that seed rows the UI cannot create. */
async function accountId(email: string): Promise<string> {
	const { client, db } = createDb(databaseUrl(), { max: 1 });
	try {
		const [account] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
		if (!account) throw new Error('account not found');
		return account.id;
	} finally {
		await client.end();
	}
}

test('the verse menu highlights a verse in every translation', async ({ page }) => {
	await register(page, uniqueEmail());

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

test('picking the active colour again clears the verse', async ({ page }) => {
	await register(page, uniqueEmail());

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

test('selecting verse text marks nothing and leaves the browser its own selection', async ({
	page
}) => {
	await register(page, uniqueEmail());
	await page.goto('/Joh3');

	const target = verse(page, 'SEEDDE', JOHN_16).locator('.verse-text').last();
	await target.hover();
	const box = (await target.boundingBox())!;

	await page.mouse.move(box.x + 4, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width - 4, box.y + box.height / 2, { steps: 10 });
	await page.mouse.up();

	// No palette, no menu: a drag across the text is a text selection and nothing else.
	await expect(swatches(page)).toHaveCount(0);
	await expect(page.getByRole('menu')).toHaveCount(0);

	// And the browser's own selection still works, so the text can be copied.
	expect(await page.evaluate(() => window.getSelection()?.toString().trim().length ?? 0)) //
		.toBeGreaterThan(0);
});

test('a stored word range is still painted, in its own translation only', async ({ page }) => {
	await page.setViewportSize({ width: 1200, height: 750 });
	const email = uniqueEmail();
	await register(page, email);
	const userId = await accountId(email);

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

test('a stored section spanning two verses is still painted across both', async ({ page }) => {
	const email = uniqueEmail();
	await register(page, email);
	const userId = await accountId(email);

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
	page
}) => {
	const email = uniqueEmail();
	await register(page, email);
	const userId = await accountId(email);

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
	page
}) => {
	const email = uniqueEmail();
	await register(page, email);
	const userId = await accountId(email);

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
