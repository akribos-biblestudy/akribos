import { and, count, desc, eq, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { newsPosts, newsReads, newsletterSubscriptions, users } from '../db/schema.ts';
import { appReleasePattern, type AppVersion } from './app-version.ts';

const NEWS_PAGE_SIZE = 20;
const publicationOrder = [desc(newsPosts.publishedAt), desc(newsPosts.id)];
const readBy = (userId: string) =>
	and(eq(newsReads.postId, newsPosts.id), eq(newsReads.userId, userId));
const hasReceipt = sql<boolean>`${newsReads.userId} is not null`;

// Keep any historic receipts, but retire the old automatically installed welcome message.
const visiblePost = and(
	isNull(newsPosts.withdrawnAt),
	ne(newsPosts.id, '65d11e70-2427-4ab9-96dc-a225ee7a1925')
);
export const editorialPost = and(
	visiblePost,
	isNull(newsPosts.releaseRepo),
	isNull(newsPosts.releaseKey)
);

export async function latestWebReleaseTag(db: Database) {
	const [post] = await db
		.select({ tag: newsPosts.releaseTag })
		.from(newsPosts)
		.where(and(visiblePost, eq(newsPosts.releaseRepo, 'web'), isNotNull(newsPosts.releaseTag)))
		.orderBy(...publicationOrder)
		.limit(1);
	return post?.tag ?? null;
}

// Limit the input before picking the latest post, ranking links or paginating.
// Unparseable app tags give NULL and are excluded. Editorial posts have no repo.
function visibleNews(installed?: AppVersion) {
	if (!installed) return visiblePost;
	const [major, minor, patch] = installed;
	return and(
		visiblePost,
		or(
			isNull(newsPosts.releaseRepo),
			and(
				eq(newsPosts.releaseRepo, 'app'),
				sql`regexp_match(${newsPosts.releaseTag}, ${appReleasePattern})::int[]
					<= array[${major}, ${minor}, ${patch}]::int[]`
			)
		)
	);
}

export async function newestUnread(db: Database, userId: string, installed?: AppVersion) {
	// Choose the latest visible publication first. Filtering out receipts in SQL would
	// promote an older post after the reader acknowledged the latest one.
	const [post] = await db
		.select({ id: newsPosts.id, title: newsPosts.title, read: hasReceipt })
		.from(newsPosts)
		.leftJoin(newsReads, readBy(userId))
		.where(visibleNews(installed))
		.orderBy(...publicationOrder)
		.limit(1);
	return post && !post.read ? { id: post.id, title: post.title } : null;
}

export async function newsPage(
	db: Database,
	userId: string | null,
	page: number,
	entry: string | null,
	installed?: AppVersion
) {
	const visible = and(
		visibleNews(installed),
		userId ? undefined : isNotNull(newsPosts.releaseRepo)
	);
	// Resolve a linked entry and its surrounding page against the same snapshot.
	return db.transaction(
		async (tx) => {
			const total = await tx.$count(newsPosts, visible);
			const pageCount = Math.max(1, Math.ceil(total / NEWS_PAGE_SIZE));
			let pageNumber = Math.min(pageCount, Math.max(1, page));
			if (entry) {
				const [rank] = await tx.execute<{ preceding: number }>(sql`
				with visible as (select id, published_at from news_posts where ${visible})
				select (select count(*)::int from visible p where (p.published_at, p.id) > (a.published_at, a.id)) as preceding
				from visible a where a.id = ${entry}
			`);
				if (rank) pageNumber = 1 + Math.floor(rank.preceding / NEWS_PAGE_SIZE);
			}
			const rows = await tx
				.select({
					id: newsPosts.id,
					title: newsPosts.title,
					body: newsPosts.body,
					releaseRepo: newsPosts.releaseRepo,
					releaseTag: newsPosts.releaseTag,
					publishedAt: newsPosts.publishedAt,
					read: userId ? hasReceipt : sql<boolean>`true`
				})
				.from(newsPosts)
				.leftJoin(newsReads, userId ? readBy(userId) : sql`false`)
				.where(visible)
				.orderBy(...publicationOrder)
				.limit(NEWS_PAGE_SIZE)
				.offset((pageNumber - 1) * NEWS_PAGE_SIZE);
			const [subscription] = userId
				? await tx
						.select({ subscribedAt: newsletterSubscriptions.subscribedAt })
						.from(newsletterSubscriptions)
						.where(eq(newsletterSubscriptions.userId, userId))
				: [];
			return {
				// Only the first item of the whole history can be unread, including for
				// existing accounts without receipts for older entries.
				entries: rows.map((row, index) => ({
					...row,
					read: pageNumber !== 1 || index !== 0 || row.read,
					publishedAt: row.publishedAt.toISOString()
				})),
				pageNumber,
				pageCount,
				newsletterSubscribed: !!subscription
			};
		},
		{ isolationLevel: 'repeatable read', accessMode: 'read only' }
	);
}

export async function markNewsRead(
	db: Database,
	userId: string,
	postId: string,
	installed?: AppVersion
) {
	// Only acknowledge the displayed ID. A release arriving between GET and POST stays unread.
	await db.execute(sql`
		insert into news_reads (post_id, user_id)
		select id, ${userId} from news_posts where ${visibleNews(installed)} and id = ${postId}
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
	const total = await db.$count(newsPosts, editorialPost);
	const pageCount = Math.max(1, Math.ceil(total / NEWS_PAGE_SIZE));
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
		from (select * from news_posts where ${editorialPost} order by published_at desc, id desc limit ${NEWS_PAGE_SIZE} offset ${(pageNumber - 1) * NEWS_PAGE_SIZE}) p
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
