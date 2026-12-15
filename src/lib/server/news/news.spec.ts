import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { config } from '../config.ts';
import { createDb } from '../db/client.ts';
import { newsPosts, newsReads, newsletterDeliveries, users } from '../db/schema.ts';
import { MailRejectedError, setMailer } from '../mail/index.ts';
import {
	deliverBatch,
	deliverNext,
	queueNewsletter,
	recoverInterrupted,
	retryRejected
} from './delivery.ts';
import {
	latestWebReleaseTag,
	listAdminNews,
	markNewsRead,
	newsPage,
	newestUnread,
	setSubscription
} from './posts.ts';

const { db, client } = createDb(config().DATABASE_URL, { max: 1 });
const send = vi.fn();
beforeAll(async () => {
	// All SQL, including the worker's next-job selection, stays on this connection's temporary tables.
	for (const table of [
		'users',
		'news_posts',
		'news_reads',
		'newsletter_deliveries',
		'newsletter_subscriptions'
	]) {
		await db.execute(
			sql`create temporary table ${sql.identifier(table)} (like public.${sql.identifier(table)} including all)`
		);
	}
	setMailer({ send });
});
beforeEach(async () => {
	await db.execute(sql`truncate pg_temp.users, pg_temp.news_posts, pg_temp.news_reads,
		pg_temp.newsletter_deliveries, pg_temp.newsletter_subscriptions`);
	send.mockReset();
});
afterAll(async () => {
	setMailer(undefined);
	await client.end();
});

it('queues the eligible audience once, rechecks revoked subscriptions and locks, retries only definitive rejections', async () => {
	const postId = randomUUID();
	await db.insert(newsPosts).values({ id: postId, title: 'Release', body: 'Test' });
	const people = await db
		.insert(users)
		.values(
			[
				'accepted',
				'rejected',
				'ambiguous',
				'resubscribed',
				'locked',
				'unverified',
				'later',
				'unsubscribed'
			].map((name) => ({
				email: name + '@example.invalid',
				emailVerifiedAt: name === 'unverified' ? null : new Date()
			}))
		)
		.returning({ id: users.id, email: users.email });
	const ids = Object.fromEntries(people.map((person) => [person.email.split('@')[0]!, person.id]));
	for (const name of [
		'accepted',
		'rejected',
		'ambiguous',
		'resubscribed',
		'locked',
		'unverified'
	]) {
		await setSubscription(db, ids[name]!, true);
	}
	expect(await queueNewsletter(db, postId)).toBe(true);
	await setSubscription(db, ids.later!, true);
	expect(await queueNewsletter(db, postId)).toBe(false);
	await setSubscription(db, ids.resubscribed!, false);
	await setSubscription(db, ids.resubscribed!, true);
	await db.update(users).set({ disabledAt: new Date() }).where(eq(users.id, ids.locked!));
	send.mockImplementation(async ({ to }) => {
		if (to === 'rejected@example.invalid') throw new MailRejectedError();
		if (to === 'ambiguous@example.invalid') throw new Error('Connection interrupted');
	});
	for (let i = 0; i < 5; i++) expect(await deliverNext(db, postId)).toBe(true);
	expect(await deliverNext(db, postId)).toBe(false);
	const deliveries = await db.select().from(newsletterDeliveries);
	expect(Object.fromEntries(deliveries.map((row) => [row.userId, row.status]))).toEqual({
		[ids.accepted!]: 'sent',
		[ids.rejected!]: 'failed',
		[ids.ambiguous!]: 'uncertain',
		[ids.resubscribed!]: 'skipped',
		[ids.locked!]: 'skipped'
	});
	expect(send).toHaveBeenCalledTimes(3);
	await retryRejected(db, postId);
	send.mockResolvedValue(undefined);
	expect(await deliverNext(db, postId)).toBe(true);
	expect(send).toHaveBeenLastCalledWith(
		expect.objectContaining({ to: 'rejected@example.invalid' })
	);
	expect(await deliverNext(db, postId)).toBe(false);
});

it('only flags the first publication in the entire history, without backfilling receipts', async () => {
	const firstUser = randomUUID();
	const otherUser = randomUUID();
	await db.insert(users).values([
		{ id: firstUser, email: 'one@example.invalid' },
		{ id: otherUser, email: 'two@example.invalid' }
	]);
	const archiveId = randomUUID();
	await db.insert(newsPosts).values({
		id: archiveId,
		title: 'Archiv',
		body: 'Eine Zeile',
		publishedAt: new Date('2020-01-01')
	});
	await db.insert(newsPosts).values(
		Array.from({ length: 24 }, (_, i) => ({
			id: randomUUID(),
			title: 'Beitrag ' + i,
			body: 'Test',
			publishedAt: new Date('2022-01-01')
		}))
	);
	// Older accounts may have only a few receipts. Posts published simultaneously use
	// the same ID tie-breaker in the archive and in the layout.
	await db.insert(newsReads).values({ userId: firstUser, postId: archiveId });
	const newest = await newestUnread(db, firstUser);
	const page = await newsPage(db, firstUser, 1, null);
	expect(page.entries.filter((entry) => !entry.read)).toEqual([page.entries[0]]);
	expect(page.entries[0]?.id).toBe(newest!.id);
	const archive = await newsPage(db, otherUser, 1, archiveId);
	expect(archive.pageNumber).toBe(2);
	expect(archive.entries).toContainEqual(expect.objectContaining({ id: archiveId, read: true }));
	expect(archive.entries.every((entry) => entry.read)).toBe(true);
	expect(await db.select().from(newsReads)).toEqual([{ userId: firstUser, postId: archiveId }]);
	await markNewsRead(db, firstUser, newest!.id);
	expect(await newestUnread(db, firstUser)).toBeNull();
	expect((await newsPage(db, firstUser, 1, null)).entries.every((entry) => entry.read)).toBe(true);
	expect((await newsPage(db, firstUser, 2, null)).entries.every((entry) => entry.read)).toBe(true);
	expect((await newestUnread(db, otherUser))?.id).toBe(newest!.id);
	expect(await db.select().from(newsReads)).toHaveLength(2);
});

it('keeps guest history, subscription, release versions and newsletter campaigns separate', async () => {
	const user = randomUUID();
	await setSubscription(db, user, true);
	const legacy = '65d11e70-2427-4ab9-96dc-a225ee7a1925';
	const withdrawn = randomUUID();
	const app = randomUUID();
	const web = randomUUID();
	const manual = randomUUID();
	const release = { title: 'Release', body: '## Inhalt' };
	await db.insert(newsPosts).values([
		{ ...release, id: legacy },
		{
			...release,
			id: withdrawn,
			releaseKey: 'web:3',
			releaseRepo: 'web',
			releaseTag: 'v3',
			withdrawnAt: new Date()
		},
		{ ...release, id: manual, title: 'Video', publishedAt: new Date('2026-03-01') },
		{
			...release,
			id: app,
			releaseKey: 'app:2',
			releaseRepo: 'app',
			releaseTag: 'v2',
			publishedAt: new Date('2026-02-01')
		}
	]);
	expect(await latestWebReleaseTag(db)).toBeNull();
	await db.insert(newsPosts).values({
		...release,
		id: web,
		releaseKey: 'web:1',
		releaseRepo: 'web',
		releaseTag: 'v1',
		publishedAt: new Date('2026-01-01')
	});
	expect(await latestWebReleaseTag(db)).toBe('v1');
	const guest = await newsPage(db, null, 1, manual);
	expect(guest.newsletterSubscribed).toBe(false);
	expect(guest.entries).toMatchObject([
		{ id: app, releaseRepo: 'app', releaseTag: 'v2', read: true },
		{ id: web, releaseRepo: 'web', releaseTag: 'v1', read: true }
	]);
	const page = await newsPage(db, user, 1, null);
	expect(page.newsletterSubscribed).toBe(true);
	expect(page.entries.map((entry) => entry.id)).toEqual([manual, app, web]);
	expect(page.entries.map((entry) => entry.read)).toEqual([false, true, true]);
	expect((await newestUnread(db, user))?.id).toBe(manual);
	expect((await listAdminNews(db, 1)).posts.map((post) => post.id)).toEqual([manual]);
	for (const id of [legacy, withdrawn, web, app]) expect(await queueNewsletter(db, id)).toBe(false);
	// A new release appears between displaying a manual notice and acknowledging it.
	const incoming = randomUUID();
	await db.insert(newsPosts).values({
		...release,
		id: incoming,
		releaseKey: 'app:4',
		releaseRepo: 'app',
		releaseTag: 'v4',
		publishedAt: new Date('2026-04-01')
	});
	for (const id of [manual, manual, legacy, withdrawn]) await markNewsRead(db, user, id);
	expect(await db.select().from(newsReads)).toEqual([{ userId: user, postId: manual }]);
	expect((await newestUnread(db, user))?.id).toBe(incoming);
	expect((await newsPage(db, user, 1, null)).entries.map((entry) => entry.read)).toEqual([
		false,
		true,
		true,
		true
	]);
	await markNewsRead(db, user, incoming);
	expect(await newestUnread(db, user)).toBeNull();
	expect((await newsPage(db, user, 1, null)).entries.every((entry) => entry.read)).toBe(true);
	await db.insert(newsPosts).values({
		id: randomUUID(),
		title: 'Archiv',
		body: 'Nachtrag',
		publishedAt: new Date('2025-01-01')
	});
	expect(await newestUnread(db, user)).toBeNull();
});

it('limits the native badge, history and receipts to installed app releases', async () => {
	const user = randomUUID();
	const installed = [0, 9, 1] as const;
	const tags = [
		'v0.9.0',
		'v0.9.1',
		'v0.9.2',
		'v0.10.0',
		'v1.0.0',
		'invalid',
		'v0.0.99999999999999999999'
	];
	const releases = tags.map((releaseTag, i) => ({
		id: randomUUID(),
		title: releaseTag,
		body: 'Text',
		releaseKey: 'app:' + i,
		releaseRepo: 'app' as const,
		releaseTag,
		publishedAt: new Date(Date.UTC(2026, 2, i + 1))
	}));
	const current = releases[1]!;
	const future = releases[4]!;
	const web = randomUUID();
	await db.insert(newsPosts).values([
		{ id: randomUUID(), title: 'Video', body: 'Text', publishedAt: new Date('2026-01-01') },
		{
			id: web,
			title: 'Web',
			body: 'Text',
			releaseKey: 'web:1',
			releaseRepo: 'web',
			releaseTag: 'v2.0.2',
			publishedAt: new Date('2026-04-01')
		},
		...releases
	]);

	expect((await newestUnread(db, user, installed))?.id).toBe(current.id);
	const page = await newsPage(db, user, 1, future.id, installed);
	expect(page.entries.map((entry) => entry.title)).toEqual(['v0.9.1', 'v0.9.0', 'Video']);
	expect(page.entries.map((entry) => entry.read)).toEqual([false, true, true]);
	await markNewsRead(db, user, web, installed);
	expect((await newestUnread(db, user))?.id).toBe(web);
	await markNewsRead(db, user, future.id, installed);
	await markNewsRead(db, user, current.id, installed);
	expect(await db.select().from(newsReads)).toEqual([{ userId: user, postId: current.id }]);
	expect(await newestUnread(db, user, installed)).toBeNull();
	expect((await newestUnread(db, user, [0, 10, 0]))?.title).toBe('v0.10.0');
	expect((await newestUnread(db, user, [1, 0, 0]))?.id).toBe(future.id);
	await markNewsRead(db, user, future.id);
	expect(await newestUnread(db, user, [1, 0, 0])).toBeNull();
	expect((await newsPage(db, user, 1, null)).entries).toHaveLength(tags.length + 2);
});

it('excludes newer app releases before counting pages and locating linked entries', async () => {
	const user = randomUUID();
	const installed = [0, 9, 1] as const;
	const visible = Array.from({ length: 21 }, (_, i) => ({
		id: randomUUID(),
		title: 'Hinweis ' + i,
		body: 'Text',
		publishedAt: new Date(Date.UTC(2026, 0, 21 - i))
	}));
	const hidden = Array.from({ length: 20 }, (_, i) => ({
		id: randomUUID(),
		title: 'Release',
		body: 'Text',
		releaseKey: (i % 2 ? 'app:' : 'web:') + i,
		releaseRepo: i % 2 ? ('app' as const) : ('web' as const),
		releaseTag: i % 2 ? 'v1.0.' + i : 'v0.1.0',
		publishedAt: new Date('2026-02-01')
	}));
	await db.insert(newsPosts).values([...visible, ...hidden]);
	const linked = visible[19]!.id;
	const first = await newsPage(db, user, 2, linked, installed);
	expect(first).toMatchObject({ pageCount: 2, pageNumber: 1 });
	expect(first.entries.at(-1)?.id).toBe(linked);
	expect((await newestUnread(db, user, installed))?.id).toBe(visible[0]!.id);
	const second = await newsPage(db, user, 2, hidden[0]!.id, installed);
	expect(second.pageNumber).toBe(2);
	expect(second.entries).toMatchObject([{ id: visible[20]!.id, read: true }]);
	expect(await newsPage(db, user, 1, linked)).toMatchObject({ pageCount: 3, pageNumber: 2 });
});

it('counts and ranks only visible releases for a public archive link', async () => {
	const linked = randomUUID();
	await db.insert(newsPosts).values([
		{
			id: linked,
			title: 'Web',
			body: 'Text',
			releaseKey: 'web:0',
			releaseRepo: 'web',
			releaseTag: 'v1',
			publishedAt: new Date('2020-01-01')
		},
		...Array.from({ length: 19 }, (_, i) => ({
			id: randomUUID(),
			title: 'App',
			body: 'Text',
			releaseKey: 'app:' + i,
			releaseRepo: 'app' as const,
			releaseTag: 'v1'
		})),
		{ id: randomUUID(), title: 'Video', body: 'Text' }
	]);
	const guest = await newsPage(db, null, 1, linked);
	expect(guest.pageNumber).toBe(1);
	expect(guest.pageCount).toBe(1);
	expect(guest.entries.at(-1)?.id).toBe(linked);
	expect((await newsPage(db, randomUUID(), 1, linked)).pageNumber).toBe(2);
});

it('alternates campaigns across ticks and leaves interrupted handoffs out of retries', async () => {
	const [a, b] = [randomUUID(), randomUUID()].sort() as [string, string];
	for (let i = 0; i < 4; i++) {
		const userId = randomUUID();
		await db
			.insert(users)
			.values({ id: userId, email: userId + '@example.invalid', emailVerifiedAt: new Date() });
		await setSubscription(db, userId, true);
	}
	await db.insert(newsPosts).values([
		{ id: a, title: 'A', body: 'A' },
		{ id: b, title: 'B', body: 'B' }
	]);
	await queueNewsletter(db, a);
	await queueNewsletter(db, b);
	send.mockClear().mockResolvedValue(undefined);
	const previous = await deliverBatch(db, null, 1);
	expect(previous).toBe(a);
	await deliverBatch(db, previous, 3);
	expect(send.mock.calls.map(([mail]) => mail.subject)).toEqual(['A', 'B', 'A', 'B']);

	const [candidate, active] = await db
		.select()
		.from(newsletterDeliveries)
		.where(and(eq(newsletterDeliveries.postId, a), eq(newsletterDeliveries.status, 'pending')))
		.limit(2);
	for (const [delivery, ago] of [
		[candidate!, 11],
		[active!, 1]
	] as const) {
		await db
			.update(newsletterDeliveries)
			.set({ status: 'sending', updatedAt: new Date(Date.now() - ago * 60_000) })
			.where(
				and(eq(newsletterDeliveries.userId, delivery.userId), eq(newsletterDeliveries.postId, a))
			);
	}
	await recoverInterrupted(db);
	await retryRejected(db, a);
	const statuses = await db
		.select()
		.from(newsletterDeliveries)
		.where(eq(newsletterDeliveries.postId, a));
	expect(statuses.find((row) => row.userId === candidate!.userId)?.status).toBe('uncertain');
	expect(statuses.find((row) => row.userId === active!.userId)?.status).toBe('sending');
});
