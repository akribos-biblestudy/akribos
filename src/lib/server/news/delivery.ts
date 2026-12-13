import { trackBackground } from '../background.ts';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { config } from '../config.ts';
import { newsletterMail } from '../../mail/newsletter.ts';
import type { Database } from '../db/client.ts';
import { newsPosts, newsletterDeliveries } from '../db/schema.ts';
import { logger } from '../logger.ts';
import { MailRejectedError, mailer } from '../mail/index.ts';
import { editorialPost } from './posts.ts';
import { syncGitHubReleases } from './releases.ts';

export function newsletterTransportAvailable() {
	return Boolean(config().BREVO_API_KEY || config().MAIL_TEST_OUTBOX);
}

/** Fix the recipient set once. A repeated POST, including after an empty mailing, cannot extend it. */
export async function queueNewsletter(db: Database, postId: string) {
	return db.transaction(async (tx) => {
		const [post] = await tx
			.update(newsPosts)
			.set({ mailQueuedAt: new Date() })
			.where(and(editorialPost, eq(newsPosts.id, postId), isNull(newsPosts.mailQueuedAt)))
			.returning({ id: newsPosts.id });
		if (!post) return false;
		await tx.execute(sql`
			insert into newsletter_deliveries (post_id, user_id, subscription_token)
			select ${postId}, u.id, s.token from newsletter_subscriptions s join users u on u.id = s.user_id
			where u.disabled_at is null and u.email_verified_at is not null
		`);
		return true;
	});
}

export async function retryRejected(db: Database, postId: string) {
	await db
		.update(newsletterDeliveries)
		.set({ status: 'pending', updatedAt: new Date() })
		.where(
			and(
				eq(newsletterDeliveries.postId, postId),
				eq(newsletterDeliveries.status, 'failed'),
				inArray(
					newsletterDeliveries.postId,
					db.select({ id: newsPosts.id }).from(newsPosts).where(editorialPost)
				)
			)
		);
}

/** Commit the claim before contacting the provider: a crash after acceptance must not resend. */
export async function deliverNext(db: Database, postId: string) {
	const [job] = await db.execute<{ post_id: string; user_id: string }>(sql`
		update newsletter_deliveries set status = 'sending', updated_at = now()
		where (post_id, user_id) = (
			select post_id, user_id from newsletter_deliveries where post_id = ${postId} and status = 'pending'
			order by updated_at, post_id, user_id limit 1 for update skip locked
		) returning post_id, user_id
	`);
	if (!job) return false;
	const [recipient] = await db.execute<{
		email: string;
		token: string;
		title: string;
		body: string;
	}>(sql`
		select u.email, s.token, news_posts.title, news_posts.body from newsletter_deliveries d
		join newsletter_subscriptions s on s.user_id = d.user_id and s.token = d.subscription_token
		join users u on u.id = s.user_id and u.disabled_at is null and u.email_verified_at is not null
		join news_posts on news_posts.id = d.post_id and ${editorialPost}
		where d.post_id = ${job.post_id} and d.user_id = ${job.user_id}
	`);
	let status: 'sent' | 'skipped' | 'failed' | 'uncertain' = 'skipped';
	if (recipient) {
		try {
			await mailer().send({
				to: recipient.email,
				...newsletterMail(recipient.title, recipient.body, config().ORIGIN, recipient.token)
			});
			status = 'sent';
		} catch (error) {
			// A lost response may follow a successful submission. Only an explicit rejection is retryable.
			status = error instanceof MailRejectedError ? 'failed' : 'uncertain';
		}
	}
	await db
		.update(newsletterDeliveries)
		.set({ status, updatedAt: new Date() })
		.where(
			and(
				eq(newsletterDeliveries.postId, job.post_id),
				eq(newsletterDeliveries.userId, job.user_id)
			)
		);
	return true;
}

/** Rotate among campaigns even when more campaigns are pending than fit into one tick. */
export async function deliverBatch(db: Database, previous: string | null, limit: number) {
	const pending = await db
		.selectDistinct({ id: newsletterDeliveries.postId })
		.from(newsletterDeliveries)
		.where(eq(newsletterDeliveries.status, 'pending'))
		.orderBy(newsletterDeliveries.postId);
	const ids = pending.map((post) => post.id);
	const first = ids.findIndex((id) => previous === null || id > previous);
	const rotation = first > 0 ? [...ids.slice(first), ...ids.slice(0, first)] : ids;
	let delivered = 0;
	while (delivered < limit && rotation.length) {
		const id = rotation.shift()!;
		if (await deliverNext(db, id)) {
			rotation.push(id);
			previous = id;
			delivered++;
		}
	}
	return previous;
}

export async function recoverInterrupted(db: Database) {
	await db.execute(sql`
		update newsletter_deliveries set status = 'uncertain', updated_at = now()
		where status = 'sending' and updated_at < now() - interval '10 minutes'
	`);
}

let timer: ReturnType<typeof setInterval> | undefined;
let releaseTimer: ReturnType<typeof setInterval> | undefined;
export function stopNewsWorker() {
	clearInterval(timer);
	clearInterval(releaseTimer);
	timer = releaseTimer = undefined;
}

export function startNewsWorker(db: Database) {
	if (timer) return;
	// Keep release fetches independent of the newsletter provider and its delivery loop.
	if (process.env.AKRIBOS_DISABLE_RELEASE_SYNC !== '1') {
		const sync = () => trackBackground(syncGitHubReleases(db));
		sync();
		releaseTimer = setInterval(sync, 30 * 60_000).unref();
	}
	let running = false;
	let nextRecovery = 0;
	let previous: string | null = null;
	async function tick() {
		if (running) return;
		running = true;
		try {
			if (!newsletterTransportAvailable()) return;
			if (Date.now() >= nextRecovery) {
				await recoverInterrupted(db);
				nextRecovery = Date.now() + 300_000;
			}
			previous = await deliverBatch(db, previous, 20);
		} catch {
			logger.warn('news worker tick failed');
		} finally {
			running = false;
		}
	}
	trackBackground(tick());
	timer = setInterval(() => trackBackground(tick()), 10_000);
	timer.unref();
}
