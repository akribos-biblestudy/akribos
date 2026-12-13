import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, expect, it } from 'vitest';
import { getDb, closeDb } from '../db';
import { users, sessions, readingPlanLibraries } from '../db/schema';
import { syncInput, syncReadingPlans } from './reading-plans';
const owner = randomUUID();
const browser = 'a'.repeat(32),
	mobile = 'b'.repeat(32);
const day = '2026-12-11T12:05:00.000Z';
const plan = {
	id: 'legacy',
	name: 'Johannes',
	from: 0,
	to: 10,
	unit: 'Wochen',
	amount: 2,
	start: '2026-12-07',
	weekdays: [1, 5],
	weighted: true,
	done: [1],
	completedAt: { 1: day },
	selected: 0
};
const add = { kind: 'add', plan, imported: true };
const mark = (index: number, at: string | null = day) => ({ kind: 'mark', id: plan.id, index, at });
const db = getDb();
const sessionId = randomUUID();
function sync(client: string, after: number, ...changes: unknown[]) {
	return syncReadingPlans(
		db,
		owner,
		sessionId,
		syncInput.parse({ owner, client, after, revision: null, changes })
	);
}
afterAll(async () => {
	await db.delete(users).where(eq(users.id, owner));
	await closeDb();
});
it('validates ordinals, timestamps and strictly bounded reading schedules', () => {
	const ok = (p: object) =>
		syncInput.safeParse({
			owner,
			client: mobile,
			after: 0,
			revision: null,
			changes: [{ ...add, plan: { ...plan, ...p } }]
		}).success;
	expect(ok({})).toBe(true);
	expect(ok({ done: [4] })).toBe(false);
	expect(ok({ completedAt: { 2: day } })).toBe(false);
	expect(ok({ weekdays: [3, 3] })).toBe(false);
	expect(ok({ start: '2026-02-31' })).toBe(false);
});
it('combines concurrent devices, persists explicit undo, ignores lost acknowledgements and preserves deletion', async () => {
	await db.insert(users).values({ id: owner, email: owner + '@example.com' });
	await db
		.insert(sessions)
		.values({ id: sessionId, userId: owner, expiresAt: new Date(Date.now() + 100000) });
	const data = syncInput.parse({
		owner,
		client: browser,
		after: 0,
		changes: [add],
		revision: null
	});
	expect((await syncReadingPlans(db, owner, randomUUID(), data)).status).toBe(401);
	expect((await syncReadingPlans(db, randomUUID(), sessionId, data)).status).toBe(403);
	expect(await sync(browser, 0)).toMatchObject({ revision: 0, library: { plans: [] } });
	expect(await sync(browser, 0, add)).toMatchObject({ through: 1, library: { plans: [plan] } });
	await Promise.all([sync(browser, 1, mark(0)), sync(mobile, 0, mark(2))]);
	expect(await sync(mobile, 1)).toMatchObject({
		revision: 3,
		library: { plans: [{ completedAt: { 0: day, 1: day, 2: day }, selected: 3 }] }
	});
	await sync(browser, 2, mark(2, null), { kind: 'pause', id: plan.id, paused: true });
	expect(await sync(mobile, 0, mark(2))).toMatchObject({
		revision: 4,
		library: { plans: [{ done: [1, 0], paused: true, selected: 2 }] }
	});
	expect((await sync(mobile, 5, mark(0))).status).toBe(409);
	await sync(browser, 4, { kind: 'remove', id: plan.id });
	expect(await sync(browser, 0, add)).toMatchObject({ through: 5, library: { plans: [] } });
	expect(await sync(mobile, 1, mark(2))).toMatchObject({ library: { plans: [], active: null } });
	await db.delete(users).where(eq(users.id, owner));
	expect(
		await db.select().from(readingPlanLibraries).where(eq(readingPlanLibraries.userId, owner))
	).toEqual([]);
});
