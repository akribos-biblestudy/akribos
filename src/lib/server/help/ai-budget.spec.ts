import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { createDb } from '$lib/server/db/client';
import { nextHelpBudget, reserveHelpBudget } from './ai-budget';

const time = Date.UTC(2026, 1, 1, 12);
const now = { at: time, account: 'A', ip: 'I', neurons: 32 };
const empty = { month: '2026-02', monthCalls: 0, events: [] };

it('enforces UTC and rolling limits, including days and months changing during requests', () => {
	const previous = (n: number, props: Partial<typeof now>) =>
		Array.from({ length: n }, () => ({ ...now, ...props }));
	expect(nextHelpBudget({ ...empty, monthCalls: 5000 }, now)).toBeNull();
	expect(
		nextHelpBudget({ ...empty, events: previous(250, { account: 'B', ip: 'J', neurons: 1 }) }, now)
	).toBeNull();
	expect(
		nextHelpBudget({ ...empty, events: previous(1, { account: 'B', ip: 'J', neurons: 7970 }) }, now)
	).toBeNull();
	expect(
		nextHelpBudget({ ...empty, events: previous(20, { at: time - 3_600_000 }) }, now)
	).toBeNull();
	expect(
		nextHelpBudget({ ...empty, events: previous(60, { at: time - 3_600_000, account: 'B' }) }, now)
	).toBeNull();
	expect(nextHelpBudget({ ...empty, events: previous(6, { account: 'B' }) }, now)).toBeNull();
	expect(nextHelpBudget({ ...empty, events: previous(3, {}) }, now)).toBeNull();
	const midnight = Date.UTC(2026, 2, 1);
	const beforeMidnight = {
		...empty,
		monthCalls: 5000,
		events: previous(3, { at: midnight - 2000 })
	};
	expect(nextHelpBudget(beforeMidnight, { ...now, at: midnight })).toBeNull();
	expect(nextHelpBudget(beforeMidnight, { ...now, at: midnight + 60_000 })).toMatchObject({
		month: '2026-03',
		monthCalls: 1
	});
});

// Exercise two independent PostgreSQL pools and a reopened one. The temporary
// schema owns its settings row; the installation's quota and settings stay intact.
it('serializes competing reservations and keeps committed ones after reconnecting', async () => {
	const url = new URL(process.env.DATABASE_URL!);
	const admin = createDb(url.href);
	const schema = 'help_ai_' + randomUUID().replaceAll('-', '');
	const sql = admin.client;
	let first: ReturnType<typeof createDb> | undefined,
		second: ReturnType<typeof createDb> | undefined;
	try {
		await sql`create schema ${sql(schema)}`;
		await sql`create table ${sql(schema)}.settings (like public.settings including all)`;
		url.searchParams.set('options', '-c search_path=' + schema);
		first = createDb(url.href);
		second = createDb(url.href);
		expect((await first.client`select current_schema() as value`)[0]!.value).toBe(schema);
		const calls = await Promise.all(
			Array.from({ length: 12 }, (_, i) =>
				reserveHelpBudget(
					i % 2 ? first!.db : second!.db,
					'reader',
					'127.0.0.1',
					'fixture-secret',
					71
				)
			)
		);
		expect(calls.filter(Boolean)).toHaveLength(3);
		await second.client.end();
		second = createDb(url.href);
		expect(await reserveHelpBudget(second.db, 'reader', '127.0.0.1', 'fixture-secret', 71)).toBe(
			false
		);
		const [row] = await second.client`select value from settings`;
		expect(row!.value.monthCalls).toBe(3);
		expect(JSON.stringify(row)).not.toContain('reader');
		expect(JSON.stringify(row)).not.toContain('127.0.0.1');
		await second.client`update settings set value='{}'::jsonb`;
		expect(await reserveHelpBudget(second.db, 'another', '127.0.0.2', 'fixture-secret', 71)).toBe(
			false
		);
	} finally {
		await first?.client.end();
		await second?.client.end();
		await sql`drop schema if exists ${sql(schema)} cascade`;
		await sql.end();
	}
});
