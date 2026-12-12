import { test, expect, type Page } from '@playwright/test';
import { SEED_ADMIN, SEED_READER } from '../scripts/seed-fixtures';

const question = 'Wie mache ich eine Wortstudie';
const studyGuide = '.search-result[href^="/help/strong#wortstudie-durchfuehren"]';

async function search(page: Page, query: string) {
	const input = page.getByRole('searchbox', { name: 'Hilfe durchsuchen' });
	await input.fill(query);
	await input.press('Enter');
	await expect(page).toHaveURL(
		(url) => url.pathname === '/help' && url.searchParams.get('q') === query
	);
	await expect(input).toHaveValue(query);
}

async function expectStudyResults(page: Page) {
	const results = page.locator('a.search-result');
	await expect(results.nth(1)).toBeVisible();
	await expect(page.locator('.question-help, .answer')).toHaveCount(0);
	const titles = await results.getByRole('heading', { level: 3 }).allTextContents();
	expect(new Set(titles).size).toBeGreaterThanOrEqual(2);
	const guide = page.locator(studyGuide);
	await expect(guide.getByRole('heading')).toHaveText(
		'Ein Wort im griechischen oder hebräischen Text untersuchen'
	);
	await expect(guide.locator('.result-label')).toContainText('Nutzerhilfe');
	await expect(guide.locator('p')).toHaveText(/\S/);
}

test('phone help uses one GET search for questions and keywords with ordinary article links', async ({
	page
}) => {
	await page.setViewportSize({ width: 360, height: 720 });
	const unexpected: string[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (
			(url.pathname.startsWith('/help') && request.method() !== 'GET') ||
			url.hostname === 'api.cloudflare.com'
		) {
			unexpected.push(request.url());
		}
	});
	await page.goto('/help');
	await expect(page.getByRole('heading', { name: 'Was möchtest du in Akribos tun?' })).toHaveCount(
		0
	);
	await expect(
		page.locator('form[action*="/ask"], input[name=question], input[name=ai]')
	).toHaveCount(0);
	await search(page, question);
	await expectStudyResults(page);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
	await page.reload();
	await expectStudyResults(page);
	await page.locator(studyGuide).click();
	await expect(page.locator('#wortstudie-durchfuehren')).toBeVisible();

	// The same search on a topic page still resolves precise keywords to individual steps.
	await search(page, 'Stiftsymbol');
	await expect(
		page.locator('.search-result[href="/help/reader#arbeitsbereich-einrichten--wechseln"]')
	).toBeVisible();
	await expect(page.locator(studyGuide)).toHaveCount(0);
	expect(unexpected).toEqual([]);
});

test('question search returns private results and restricts administrative guides to admins', async ({
	page
}) => {
	const query = new URLSearchParams({ q: 'Wie kann ich ein Sofort-Backup herunterladen?' });
	for (const account of [null, SEED_READER, SEED_ADMIN]) {
		if (account) {
			await page.context().clearCookies();
			await page.goto('/login');
			await page.getByLabel('E-Mail-Adresse').fill(account.email);
			await page.getByRole('button', { name: 'Weiter', exact: true }).click();
			await page.getByLabel('Passwort', { exact: true }).fill(account.password);
			await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
			await expect(page).not.toHaveURL(/\/login/);
		}
		const response = (await page.goto(`/help?${query}`))!;
		expect(response.status()).toBe(200);
		expect(response.headers()['cache-control']).toContain('private, no-store');
		expect(response.headers().vary?.toLowerCase()).toContain('cookie');
		await expect(page.locator('input[name=ai], input[name=question]')).toHaveCount(0);
		if (account === SEED_ADMIN) {
			await expect(
				page.locator('.search-result[href^="/help/administration#backups-einrichten"]')
			).toBeVisible();
		} else {
			await expect(page.locator('a[href^="/help/administration"]')).toHaveCount(0);
			expect(await response.text()).not.toContain('/help/administration');
		}
	}
});

test('the legacy help action still checks access and bounds question length', async ({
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
});

test('question search works without JavaScript', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
	try {
		const page = await context.newPage();
		await page.goto('/help');
		await search(page, question + '?');
		await expectStudyResults(page);
	} finally {
		await context.close();
	}
});
