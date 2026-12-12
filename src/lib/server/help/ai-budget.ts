import { createHmac } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '$lib/server/db/client';
import { settings } from '$lib/server/db/schema';

const KEY = 'help-ai-budget-v1';
const DAY = 86_400_000;
const MINUTE = 60_000;
const event = z.strictObject({
	at: z.int().nonnegative(),
	account: z.string().regex(/^[0-9a-f]{64}$/),
	ip: z.string().regex(/^[0-9a-f]{64}$/),
	neurons: z.int().positive()
});
const ledger = z.strictObject({
	month: z.string().regex(/^(?:|[0-9]{4}-(?:0[1-9]|1[0-2]))$/),
	monthCalls: z.int().nonnegative(),
	events: z.array(event).max(500)
});
type Ledger = z.infer<typeof ledger>;
type Reservation = z.infer<typeof event>;

export function nextHelpBudget(previous: Ledger, current: Reservation): Ledger | null {
	const now = current.at,
		midnight = Math.floor(now / DAY) * DAY;
	// Keep the overlapping minute across UTC midnight for rolling limits.
	const events = previous.events.filter((item) => item.at >= Math.min(midnight, now - MINUTE));
	if (events.some((item) => item.at > now)) return null;
	const today = events.filter((item) => item.at >= midnight);
	const recent = events.filter((item) => item.at > now - MINUTE);
	const month = new Date(now).toISOString().slice(0, 7);
	const monthCalls = previous.month === month ? previous.monthCalls : 0;
	if (
		monthCalls >= 5000 ||
		today.length >= 250 ||
		today.reduce((sum, item) => sum + item.neurons, current.neurons) > 8000 ||
		today.filter((item) => item.account === current.account).length >= 20 ||
		today.filter((item) => item.ip === current.ip).length >= 60 ||
		recent.filter((item) => item.account === current.account).length >= 3 ||
		recent.filter((item) => item.ip === current.ip).length >= 6
	)
		return null;
	return { month, monthCalls: monthCalls + 1, events: [...events, current] };
}

/** One bounded ledger. Every deployment instance serializes the whole reservation;
 * a timeout consumes it too. Never discard corrupt counters to make another call. */
export async function reserveHelpBudget(
	db: Database,
	account: string,
	ip: string,
	secret: string,
	neurons: number
) {
	if (!account || !ip || !Number.isSafeInteger(neurons) || neurons <= 0) return false;
	const hash = (value: string) =>
		createHmac('sha256', secret)
			.update('help-ai:v1:' + value)
			.digest('hex');
	return db.transaction(async (tx) => {
		await tx.execute(sql`set local lock_timeout = '1s'`);
		await tx
			.insert(settings)
			.values({ key: KEY, value: { month: '', monthCalls: 0, events: [] } })
			.onConflictDoNothing();
		const [row] = await tx
			.select({ value: settings.value })
			.from(settings)
			.where(eq(settings.key, KEY))
			.for('update');
		const parsed = ledger.safeParse(row?.value);
		if (!parsed.success) return false;
		// Read database time after acquiring the row, including when another
		// instance held the lock over a UTC day/month boundary.
		const [clock] = await tx.execute<{ now: string }>(
			sql`select (extract(epoch from clock_timestamp()) * 1000)::bigint::text as now`
		);
		const value = nextHelpBudget(parsed.data, {
			at: Number(clock!.now),
			account: hash('account:' + account),
			ip: hash('ip:' + ip),
			neurons
		});
		if (!value) return false;
		await tx.update(settings).set({ value, updatedAt: new Date() }).where(eq(settings.key, KEY));
		return true;
	});
}
