import { and, eq, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { portionCount, chapters } from '$lib/reading-plans/model';
import { applyChange, emptyLibrary } from '$lib/reading-plans/sync';
import type { Database } from '../db/client';
import { users, sessions, readingPlanLibraries as libraries } from '../db/schema';

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const index = z
	.number()
	.int()
	.min(0)
	.max(chapters.length - 1);
const time = z.iso.datetime();
const plan = z
	.strictObject({
		id,
		name: z
			.string()
			.trim()
			.min(1)
			.max(80)
			.refine((n) => !n.includes('\0')),
		from: index,
		to: index,
		amount: z.number().int().min(1).max(366),
		unit: z.enum(['Tage', 'Wochen', 'Monate', 'Jahre']),
		weighted: z.boolean(),
		start: z.iso.date(),
		weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional(),
		paused: z.boolean().optional(),
		selected: index,
		done: z.array(index).max(chapters.length),
		completedAt: z.record(z.string().regex(/^(0|[1-9]\d{0,3})$/), time).optional()
	})
	.refine((p) => {
		const count = portionCount(p);
		const done = new Set(p.done);
		return (
			count > 0 &&
			p.selected < count &&
			done.size === p.done.length &&
			p.done.every((i) => i < count) &&
			Object.keys(p.completedAt ?? {}).every((i) => done.has(Number(i)))
		);
	});

export const syncInput = z.strictObject({
	owner: z.uuid(),
	client: z.string().regex(/^[a-f0-9]{32}$/),
	after: z.int().nonnegative(),
	revision: z.int().nonnegative().nullable(),
	changes: z
		.array(
			z.discriminatedUnion('kind', [
				z.strictObject({ kind: z.literal('add'), plan, imported: z.boolean().optional() }),
				z.strictObject({ kind: z.literal('mark'), id, index, at: time.nullable() }),
				z.strictObject({ kind: z.literal('select'), id, index: index.optional() }),
				z.strictObject({ kind: z.literal('pause'), id, paused: z.boolean() }),
				z.strictObject({ kind: z.literal('remove'), id })
			])
		)
		.max(64)
});

type Input = z.infer<typeof syncInput>;
type Row = typeof libraries.$inferSelect;

// Clients keep their queue until acknowledgement. Replaying a request after a lost
// response must not undo changes made in the meantime, even after a deletion.
export function reconcile(row: Row | undefined, input: Input) {
	const { client, after, changes } = input;
	const through = row?.offsets[client] ?? 0;
	if (after > through) return { status: 409 } as const;
	const fresh = changes.slice(through - after);
	const revision = row?.revision ?? 0;
	const library = row?.library ?? emptyLibrary();
	if (!fresh.length) {
		return {
			status: 200,
			through,
			revision,
			library: !changes.length && input.revision === revision ? undefined : library
		} as const;
	}
	const next = fresh.reduce(applyChange, library);
	if (next.plans.length > 128 || (!through && Object.keys(row?.offsets ?? {}).length >= 1024))
		return { status: 422 } as const;
	return {
		status: 200,
		through: through + fresh.length,
		revision: revision + 1,
		library: next
	} as const;
}

export async function syncReadingPlans(
	db: Database,
	userId: string,
	sessionId: string,
	input: Input
) {
	if (userId !== input.owner) return { status: 403 } as const;
	if (!input.changes.length) {
		// Passive refresh never creates rows or locks the account.
		const [row] = await db.select().from(libraries).where(eq(libraries.userId, userId));
		return reconcile(row, input);
	}
	return db.transaction(async (tx) => {
		const [user] = await tx
			.select({ id: users.id })
			.from(users)
			.where(and(eq(users.id, userId), isNull(users.disabledAt)))
			.for('update');
		if (!user) return { status: 401 } as const;
		const [session] = await tx
			.select({ id: sessions.id })
			.from(sessions)
			.where(
				and(
					eq(sessions.id, sessionId),
					eq(sessions.userId, userId),
					gt(sessions.expiresAt, new Date())
				)
			)
			.for('update');
		if (!session) return { status: 401 } as const;
		const [row] = await tx.select().from(libraries).where(eq(libraries.userId, userId));
		const result = reconcile(row, input);
		if (result.status === 200 && result.library && result.revision !== (row?.revision ?? 0)) {
			const data = {
				library: result.library,
				revision: result.revision,
				offsets: { ...row?.offsets, [input.client]: result.through }
			};
			await tx
				.insert(libraries)
				.values({ userId, ...data })
				.onConflictDoUpdate({ target: libraries.userId, set: data });
		}
		return result;
	});
}
