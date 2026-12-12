import { test, expect } from '@playwright/test';
import { SEED_ADMIN, SEED_READER } from '../scripts/seed-fixtures';

test('Bedienhilfe answers on a phone, quotes sources and keeps questions out of URLs', async ({
	page
}) => {
	await page.setViewportSize({ width: 360, height: 720 });
	await page.goto('/help');
	const help = page.getByRole('region', { name: 'Was möchtest du in Akribos tun?' });
	await help.getByRole('button', { name: 'Wie lese ich zwei Bibeln nebeneinander?' }).click();
	await expect(
		help.getByRole('heading', { name: 'Zwei Bibeln nebeneinander lesen' })
	).toBeVisible();
	await expect(help.locator('ol li')).toHaveCount(3);
	const source = help.getByRole('link', { name: 'Bibel und Kommentar nebeneinander öffnen' });
	await expect(source).toHaveAttribute('href', '/help/reader#werke-tabs-und-layouts--schnellstart');
	await source.click();
	await expect(page.locator('#werke-tabs-und-layouts--schnellstart')).toBeInViewport();

	await page.goto('/help');
	const field = page.getByLabel('Deine Frage zur Bedienung');
	await field.fill('Wie wird man laut Bibel gerecht?');
	await field.press('Enter');
	await expect(help.getByText('Gib zum Beispiel „gerecht“', { exact: false })).toBeVisible();
	await expect(help.locator('ol li')).toHaveCount(4);
	expect(page.url()).not.toContain('gerecht');
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('Bedienhilfe rechecks admin access and returns private responses', async ({
	page,
	request,
	baseURL
}) => {
	const form = { question: 'Sofort-Backup herunterladen', ai: 'cloudflare' };
	const headers = {
		origin: new URL(baseURL!).origin,
		accept: 'application/json',
		'x-sveltekit-action': 'true'
	};
	const response = await request.post('/help?/ask', { form, headers });
	expect(response.status()).toBe(200);
	expect(response.headers()['cache-control']).toContain('private, no-store');
	expect(response.headers().vary?.toLowerCase()).toContain('cookie');
	expect(await response.text()).not.toContain('/help/administration');

	const oversized = await request.post('/help?/ask', {
		form: { question: 'a'.repeat(501) },
		headers
	});
	expect(await oversized.json()).toMatchObject({ type: 'failure', status: 400 });

	for (const account of [SEED_READER, SEED_ADMIN]) {
		await page.context().clearCookies();
		await page.goto('/login');
		await page.getByLabel('E-Mail-Adresse').fill(account.email);
		await page.getByRole('button', { name: 'Weiter', exact: true }).click();
		await page.getByLabel('Passwort', { exact: true }).fill(account.password);
		await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
		await expect(page).not.toHaveURL(/\/login/);
		await page.goto('/help');
		await expect(page.locator('input[name=ai]')).toHaveCount(0);
		await page.getByLabel('Deine Frage zur Bedienung').fill(form.question);
		await page.getByRole('button', { name: 'Anleitung finden' }).click();
		await expect(page.locator('.answer')).toBeVisible();
		if (account === SEED_READER) {
			await expect(page.locator('.answer a[href^="/help/administration"]')).toHaveCount(0);
		} else {
			await expect(
				page.getByRole('heading', { name: 'Eine Datenbanksicherung herunterladen' })
			).toBeVisible();
			await expect(page.locator('.answer a')).toHaveAttribute(
				'href',
				'/help/administration#backups-einrichten--sofort'
			);
		}
	}
});

test('Bedienhilfe works without JavaScript and offers the complete study guide on uncertainty', async ({
	browser,
	baseURL
}) => {
	const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
	try {
		const page = await context.newPage();
		await page.goto('/help');
		await page.getByLabel('Deine Frage zur Bedienung').fill('Pinguin');
		await page.getByRole('button', { name: 'Anleitung finden' }).click();
		await expect(
			page.getByText('Dazu habe ich keine eindeutige Anleitung gefunden.')
		).toBeVisible();
		await page
			.getByRole('button', { name: 'Eine biblische Frage mit den Werkzeugen untersuchen' })
			.click();
		await expect(page.locator('.answer ol li')).toHaveCount(4);
	} finally {
		await context.close();
	}
});
