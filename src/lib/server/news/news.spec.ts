import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { config } from '../config.ts';
import { createDb } from '../db/client.ts';
import { newsPosts, newsletterDeliveries, users } from '../db/schema.ts';
import { MailRejectedError, setMailer } from '../mail/index.ts';
import { deliverNext, queueNewsletter, retryRejected } from './delivery.ts';
import {
	markNewsRead,
	newsPage,
	newestUnread,
	publishBundledNews,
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
	for (let i = 0; i < 5; i++) expect(await deliverNext(db)).toBe(true);
	expect(await deliverNext(db)).toBe(false);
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
	expect(await deliverNext(db)).toBe(true);
	expect(send).toHaveBeenLastCalledWith(
		expect.objectContaining({ to: 'rejected@example.invalid' })
	);
	expect(await deliverNext(db)).toBe(false);
});

it('locates an older entry on its archive page and keeps per-account read receipts through a redeploy', async () => {
	await publishBundledNews(db);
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
	const newest = await newestUnread(db, firstUser);
	await markNewsRead(db, firstUser, newest!.id);
	await publishBundledNews(db);
	expect((await newestUnread(db, firstUser))?.id).not.toEqual(newest!.id);
	expect((await newestUnread(db, otherUser))?.id).toBe(newest!.id);
	const archive = await newsPage(db, firstUser, 1, archiveId);
	expect(archive.pageNumber).toBe(archive.pageCount);
	expect(archive.entries).toContainEqual(expect.objectContaining({ id: archiveId, read: false }));
});
