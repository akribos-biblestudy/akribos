import { test, expect } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { createDb } from '../src/lib/server/db/client.ts';
import { sessions, users } from '../src/lib/server/db/schema.ts';
import { testDatabaseUrl } from '../scripts/lib/test-database.ts';

test('legacy plans follow the account across browsers and the native Reader, including offline changes', async ({
	browser,
	page,
	context,
	baseURL
}) => {
	const { db, client } = createDb(
		process.env.E2E_DATABASE_URL ??
			testDatabaseUrl(
				process.env.DATABASE_URL ?? 'postgres://strongs:strongs@localhost:5432/strongs'
			)
	);
	const owner = randomUUID(),
		key = 'akribos:leseplan-probe:1:' + owner;
	const plan = {
		name: 'Lesen am Wochenende',
		from: 0,
		to: 20,
		id: 'legacy',
		unit: 'Wochen',
		amount: 2,
		start: '2026-01-03',
		weekdays: [6, 7],
		weighted: true,
		selected: 1,
		done: [0]
	};
	const other = await browser.newContext({ baseURL });
	const url = '/api/reading-plans';
	const headers = { origin: baseURL!, 'x-akribos-app': '1', 'x-akribos-reader-mode': 'local' };
	const data = { owner, client: '5'.repeat(32), after: 0, revision: null, changes: [] };
	try {
		expect((await context.request.post(url, { headers, data })).status()).toBe(401);
		await db.insert(users).values({
			id: owner,
			email: owner + '@example.com',
			emailVerifiedAt: new Date(),
			tourCompletedAt: new Date()
		});
		for (const c of [context, other]) {
			const token = randomUUID();
			await db.insert(sessions).values({
				userId: owner,
				id: createHash('sha256').update(token).digest('hex'),
				expiresAt: new Date(Date.now() + 60000)
			});
			await c.addCookies([{ name: 'session', value: token, url: baseURL! }]);
		}
		await page.goto('/account');
		await page.evaluate(
			({ key, plan }) =>
				localStorage.setItem(key, JSON.stringify({ active: plan.id, plans: [plan] })),
			{ key, plan }
		);
		await page.goto('/leseplaene');
		const saved = 'Pläne und Fortschritt sind mit deinem Konto synchronisiert.';
		await expect(page.getByText(saved)).toBeVisible();
		const b = await other.newPage();
		await b.goto('/leseplaene');
		await expect(b.getByText(plan.name).first()).toBeVisible();
		const mobile = await other.request.post(url, {
			headers,
			data: {
				...data,
				changes: [{ kind: 'mark', id: plan.id, index: 1, at: '2026-01-04T12:30:00.000Z' }]
			}
		});
		expect(mobile.status()).toBe(200);
		expect(mobile.headers()['cache-control']).toContain('no-store');
		expect((await mobile.json()).library.plans[0].done).toEqual([0, 1]);
		await page.getByText('Jetzt abgleichen').click();
		await expect(page.getByText(/Lesetag 3 ·/)).toBeVisible();
		await context.setOffline(true);
		await page.locator('ol.schedule .check').nth(0).click();
		await expect(page.getByText(/Abgleich ausstehend/)).toBeVisible();
		await context.setOffline(false);
		await expect(page.getByText(saved)).toBeVisible();
		await b.getByText('Jetzt abgleichen').click();
		await expect(b.getByText(/Lesetag 1 ·/)).toBeVisible();
		expect(
			(await other.request.post(url, { headers, data: { ...data, owner: randomUUID() } })).status()
		).toBe(403);
		expect(
			(
				await other.request.post(url, {
					headers: { ...headers, origin: 'https://example.net' },
					data
				})
			).status()
		).toBe(403);
	} finally {
		await other.close();
		await db.delete(users).where(eq(users.id, owner));
		await client.end();
	}
});
