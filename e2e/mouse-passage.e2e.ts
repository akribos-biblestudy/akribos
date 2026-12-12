import { expect, test, type Page } from '@playwright/test';

const verse = '.flow-column[data-resource-id="SEEDDE"] .flow-verse[data-verse-key="43:3:16"]';
const word = (page: Page, index: number) => page.locator(`${verse} [data-reader-word="${index}"]`);
const menu = (page: Page) =>
	page.getByRole('menu', { name: 'Vers Johannes 3,16 (Auszug)', exact: true });

async function openChapter(page: Page, width = 1100) {
	await page.setViewportSize({ width, height: 750 });
	await page.goto('/Joh3?layout=single&tab=1.1:SEEDDE:A:Joh3&active=1.1&focus=1');
	await expect(word(page, 6)).toHaveAttribute('data-strong', 'G25');
	await page.evaluate(() => document.fonts.ready);
	await word(page, 6).hover();
}

// Use the actual space in justified text, not the edge of a word button.
async function gap(page: Page, after: number, betweenLines = false) {
	const a = (await word(page, after).boundingBox())!;
	const b = (await word(page, after + 1).boundingBox())!;
	expect(b.x).toBeGreaterThan(a.x + a.width);
	const x = (a.x + a.width + b.x) / 2;
	const y = betweenLines ? b.y + b.height + 2 : b.y + b.height / 2;
	const hit = await page.evaluate(
		({ x, y }) => {
			const target = document.elementFromPoint(x, y);
			return target?.matches('.flow-chapter.scripture')
				? 'line'
				: target?.matches('.verse-text')
					? 'space'
					: 'other';
		},
		{ x, y }
	);
	expect(hit).toBe(betweenLines ? 'line' : 'space');
	return { x, y };
}

async function expectSelection(page: Page, first: number, last: number) {
	const actual = await page.locator(verse).evaluate((row) => {
		const ranges = [...(CSS.highlights.get('akribos-passage') ?? [])];
		const words = Array.from(row.querySelectorAll<HTMLElement>('[data-reader-word]'));
		return {
			native: window.getSelection()?.toString(),
			ranges: ranges.length,
			words: words
				.filter((word) =>
					ranges.some((range) => range instanceof Range && range.intersectsNode(word))
				)
				.map((word) => Number(word.dataset.readerWord))
		};
	});
	expect(actual).toEqual({
		native: '',
		ranges: 1,
		words: Array.from({ length: last - first + 1 }, (_, index) => first + index)
	});
}

test('dragging between spaces selects whole words in both directions, including Strong buttons', async ({
	page
}) => {
	await openChapter(page);
	const before = await gap(page, 2); // hat | Gott
	const after = await gap(page, 5); // Welt | geliebt
	for (const [start, end] of [
		[before, after],
		[after, before]
	] as const) {
		await page.mouse.move(start.x, start.y);
		await page.mouse.down();
		// A single move lands in another space, with no intermediate word hit.
		await page.mouse.move(end.x, end.y);
		await expectSelection(page, 3, 5);
		await expect(menu(page)).toBeHidden();
		await page.mouse.up();
		await expect(menu(page)).toBeVisible();
		await expectSelection(page, 3, 5);
		await page.keyboard.press('Escape');
		await expect(page.locator('[data-passage-grip]')).toHaveCount(0);
	}
});

test('a drag from the leading between lines can reverse across wrapped text', async ({ page }) => {
	await openChapter(page, 380);
	const start = await gap(page, 3, true); // Gott | die
	const nextLine = await gap(page, 10); // seinen | Sohn
	expect(nextLine.y).toBeGreaterThan(start.y);
	const earlier = await gap(page, 1); // also | hat
	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	await page.mouse.move(nextLine.x, nextLine.y);
	await expectSelection(page, 4, 10);
	await page.mouse.move(earlier.x, earlier.y);
	await expectSelection(page, 2, 3);
	await page.mouse.up();
	await expect(menu(page)).toBeVisible();
	await expectSelection(page, 2, 3);
});

test('a Strong hover leaves one selection colour and only a fresh click opens the lexicon', async ({
	page
}) => {
	await openChapter(page);
	const start = await gap(page, 2);
	const loved = word(page, 6);
	const box = (await loved.boundingBox())!;
	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	await page.mouse.move(box.x + 5, box.y + box.height / 2);
	await expectSelection(page, 3, 6);
	const styles = await page.locator(verse).evaluate((row) =>
		Array.from(row.querySelectorAll('[data-reader-word]'))
			.slice(3, 7)
			.map((el) => ({
				fill: getComputedStyle(el, '::highlight(akribos-passage)').backgroundColor,
				background: getComputedStyle(el).backgroundColor,
				decoration: getComputedStyle(el).textDecorationLine
			}))
	);
	expect(new Set(styles.map((style) => style.fill)).size).toBe(1);
	for (const style of styles) {
		expect(style.fill).not.toBe('rgba(0, 0, 0, 0)');
		expect(style.background).toBe('rgba(0, 0, 0, 0)');
		expect(style.decoration).toBe('none');
	}
	await page.mouse.up();
	await expect(menu(page)).toBeVisible();
	await page.keyboard.press('Escape');

	// Starting and ending on the same button also produces a browser click after pointerup.
	await page.mouse.move(box.x + 3, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width - 3, box.y + box.height / 2);
	await page.mouse.up();
	await expect(menu(page)).toBeVisible();
	await expectSelection(page, 6, 6);
	const lexicon = page.getByLabel('Lexikoneintrag in Strong');
	await expect(lexicon).toBeHidden();
	await page.keyboard.press('Escape');
	await loved.click();
	await expect(lexicon).toContainText('ἀγαπάω');
	await expect(page.locator('[data-passage-grip]')).toHaveCount(0);
});
