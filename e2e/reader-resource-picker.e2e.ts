import { expect, test } from '@playwright/test';

test('the resource picker starts in the category of the invoking tile on every open', async ({
	page
}) => {
	await page.goto(
		'/Joh3?layout=grid-4&tab=1.1:SEEDDE:A:Joh3&active=1.1&tab=2.1:SEEDCOMMENTARY:A:Joh3&active=2.1&tab=3.1:STRONGS_GREEK:A:Joh3&active=3.1&tab=4.1:SEEDTSK:A:Joh3&active=4.1&focus=1'
	);
	const tiles = page.locator('.reader-tile');
	const picker = page.getByRole('dialog', { name: 'Werk wählen' });
	const categories = picker.getByRole('navigation', { name: 'Kategorien' });
	for (const [index, category, resource] of [
		[1, 'Kommentare', 'SEEDCOMMENTARY'],
		[2, 'Wörterbuch', 'STRONGS_GREEK'],
		[3, 'Parallelstellen', 'SEEDTSK'],
		[0, 'Bibeln', 'SEEDDE']
	] as const) {
		await tiles.nth(index).getByTitle('Werk wechseln', { exact: true }).click();
		await expect(categories.getByRole('button', { pressed: true })).toContainText(category);
		await expect(picker.locator(`input[name="resource"][value="${resource}"]`)).toBeAttached();
		await page.keyboard.press('Escape');
		await expect(picker).not.toBeVisible();
	}

	const commentary = tiles.nth(1);
	await commentary.getByRole('button', { name: 'Ressource in Bereich 2 öffnen' }).click();
	await expect(categories.getByRole('button', { pressed: true })).toContainText('Kommentare');
	await categories.getByRole('button', { name: /^Bibeln/ }).click();
	await picker.getByRole('searchbox').fill('Testübersetzung');
	await picker.getByRole('button', { name: 'Schließen', exact: true }).click();
	await commentary.getByTitle('Werk wechseln', { exact: true }).click();
	await expect(picker.getByRole('searchbox')).toHaveValue('');
	await expect(categories.getByRole('button', { pressed: true })).toContainText('Kommentare');
});
