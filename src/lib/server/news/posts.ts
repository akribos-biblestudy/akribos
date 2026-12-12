import { and, count, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { newsPosts, newsReads, newsletterSubscriptions, users } from '../db/schema.ts';

const PAGE_SIZE = 20;
const publicationOrder = [desc(newsPosts.publishedAt), desc(newsPosts.id)];
const readBy = (userId: string) =>
	and(eq(newsReads.postId, newsPosts.id), eq(newsReads.userId, userId));

/** Stable editorial IDs: a restart or rollback must never make a read release appear new again. */
export async function publishBundledNews(db: Database) {
	await db
		.insert(newsPosts)
		.values({
			id: '65d11e70-2427-4ab9-96dc-a225ee7a1925',
			title: 'Neuigkeiten für dein Akribos-Konto',
			body: 'Unter „Neuigkeiten“ findest du Hinweise zu neuen Funktionen. Du kannst jeden Beitrag als gelesen markieren. Wenn du Hinweise auch per E-Mail erhalten möchtest, kannst du dort den Newsletter abonnieren.'
		})
		.onConflictDoNothing();
}

export async function newestUnread(db: Database, userId: string) {
	const [post] = await db
		.select({ id: newsPosts.id, title: newsPosts.title })
		.from(newsPosts)
		.leftJoin(newsReads, readBy(userId))
		.where(isNull(newsReads.userId))
		.orderBy(...publicationOrder)
		.limit(1);
	return post ?? null;
}

export async function newsPage(db: Database, userId: string, page: number, entry: string | null) {
	// Resolve a linked entry and its surrounding page against the same snapshot.
	return db.transaction(
		async (tx) => {
			const total = await tx.$count(newsPosts);
			const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
			let pageNumber = Math.min(pageCount, Math.max(1, page));
			if (entry) {
				const [rank] = await tx.execute<{ preceding: number }>(sql`
				select (select count(*)::int from news_posts p where (p.published_at, p.id) > (a.published_at, a.id)) as preceding
				from news_posts a where a.id = ${entry}
			`);
				if (rank) pageNumber = 1 + Math.floor(rank.preceding / PAGE_SIZE);
			}
			const rows = await tx
				.select({
					id: newsPosts.id,
					title: newsPosts.title,
					body: newsPosts.body,
					publishedAt: newsPosts.publishedAt,
					read: isNotNull(newsReads.userId)
				})
				.from(newsPosts)
				.leftJoin(newsReads, readBy(userId))
				.orderBy(...publicationOrder)
				.limit(PAGE_SIZE)
				.offset((pageNumber - 1) * PAGE_SIZE);
			const [subscription] = await tx
				.select({ subscribedAt: newsletterSubscriptions.subscribedAt })
				.from(newsletterSubscriptions)
				.where(eq(newsletterSubscriptions.userId, userId));
			return {
				entries: rows.map((row) => ({ ...row, publishedAt: row.publishedAt.toISOString() })),
				pageNumber,
				pageCount,
				newsletterSubscribed: !!subscription
			};
		},
		{ isolationLevel: 'repeatable read', accessMode: 'read only' }
	);
}

export async function markNewsRead(db: Database, userId: string, postId: string) {
	await db.execute(sql`
		insert into news_reads (post_id, user_id)
		select id, ${userId} from news_posts where id = ${postId}
		on conflict do nothing
	`);
}

export async function setSubscription(db: Database, userId: string, subscribed: boolean) {
	if (subscribed) {
		await db.insert(newsletterSubscriptions).values({ userId }).onConflictDoNothing();
	} else {
		await db.delete(newsletterSubscriptions).where(eq(newsletterSubscriptions.userId, userId));
	}
}

export async function unsubscribeByToken(db: Database, token: string) {
	await db.delete(newsletterSubscriptions).where(eq(newsletterSubscriptions.token, token));
}

export async function listAdminNews(db: Database, page: number) {
	const total = await db.$count(newsPosts);
	const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
	const pageNumber = Math.max(1, Math.min(pageCount, page));
	const posts = await db.execute<{
		id: string;
		title: string;
		body: string;
		queued: boolean;
		pending: number;
		sent: number;
		skipped: number;
		failed: number;
		uncertain: number;
	}>(sql`
		select p.id, p.title, p.body, p.mail_queued_at is not null as queued,
		       count(d.user_id) filter (where d.status in ('pending','sending'))::int as pending,
		       count(d.user_id) filter (where d.status = 'sent')::int as sent,
		       count(d.user_id) filter (where d.status = 'skipped')::int as skipped,
		       count(d.user_id) filter (where d.status = 'failed')::int as failed,
		       count(d.user_id) filter (where d.status = 'uncertain')::int as uncertain
		from (select * from news_posts order by published_at desc, id desc limit ${PAGE_SIZE} offset ${(pageNumber - 1) * PAGE_SIZE}) p
		left join newsletter_deliveries d on d.post_id = p.id
		group by p.id, p.title, p.body, p.mail_queued_at, p.published_at
		order by p.published_at desc, p.id desc
	`);
	const [aggregate] = await db
		.select({ subscribers: count() })
		.from(newsletterSubscriptions)
		.innerJoin(users, eq(users.id, newsletterSubscriptions.userId))
		.where(and(isNotNull(users.emailVerifiedAt), isNull(users.disabledAt)));
	return { posts: [...posts], subscribers: aggregate!.subscribers, pageNumber, pageCount };
}

export function requestedPage(value: string | null) {
	const page = Number(value);
	return Number.isSafeInteger(page) && page > 0 ? page : 1;
}
