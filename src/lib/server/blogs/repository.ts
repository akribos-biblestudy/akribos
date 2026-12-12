import { and, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { documentHtmlToPlainText } from '../../notes/document-markdown.ts';
import { parseCalendarDateValue } from '../../notes/calendar-date.ts';
import type { Database } from '../db/client.ts';
import { blogPosts, personalBlogs, documents, documentPublications, users } from '../db/schema.ts';
import { isPublicationSlug } from '../repositories/document-publications.ts';

export const BLOG_PAGE_SIZE = 24;
export type BlogFailure = 'invalid' | 'conflict' | 'slugTaken' | 'notApproved' | 'missing';
type Change = { ok: true } | { ok: false; reason: BlogFailure };

export async function saveBlog(
	db: Database,
	userId: string,
	revision: number,
	values: { slug: string; name: string; operator: string }
): Promise<Change> {
	const { slug, name, operator } = values;
	if (
		!isPublicationSlug(slug) ||
		slug.length > 64 ||
		!name ||
		name.length > 100 ||
		!operator ||
		operator.length > 4000
	)
		return { ok: false, reason: 'invalid' };
	if (revision === 0) {
		const rows = await db
			.insert(personalBlogs)
			.values({ userId, slug, name, operator })
			.onConflictDoNothing()
			.returning({ id: personalBlogs.userId });
		return rows.length ? { ok: true } : { ok: false, reason: 'slugTaken' };
	}
	const rows = await db
		.update(personalBlogs)
		.set({
			name,
			operator,
			revision: revision + 1,
			status: sql`case when ${personalBlogs.status} = 'suspended' then 'suspended'
			when ${personalBlogs.name} = ${name} and ${personalBlogs.operator} = ${operator}
			then ${personalBlogs.status} else 'pending' end`
		})
		.where(
			and(
				eq(personalBlogs.userId, userId),
				eq(personalBlogs.slug, slug),
				eq(personalBlogs.revision, revision)
			)
		)
		.returning({ id: personalBlogs.userId });
	return rows.length ? { ok: true } : { ok: false, reason: 'conflict' };
}

/** Approval and publication serialize on the same blog row. The separately shared snapshot is locked
 * while copying. Later updates of that snapshot never implicitly replace the public blog post. */
export async function publishPost(
	db: Database,
	userId: string,
	revision: number,
	input: { documentId: string; sourceDate: string; slug: string; tags: string[] }
): Promise<Change> {
	if (
		!isPublicationSlug(input.slug) ||
		input.tags.length > 20 ||
		input.tags.some((tag) => tag.length > 80)
	)
		return { ok: false, reason: 'invalid' };
	return db.transaction(async (tx) => {
		const [blog] = await tx
			.select()
			.from(personalBlogs)
			.where(eq(personalBlogs.userId, userId))
			.for('update');
		if (blog?.status !== 'approved') return { ok: false, reason: 'notApproved' };
		if (blog.revision !== revision) return { ok: false, reason: 'conflict' };
		// Revoking or updating a link locks the document before its publication. Acquire the same
		// lock before reading the snapshot so a concurrent revoke cannot deadlock with the FK insert.
		const [owned] = await tx
			.select({ id: documents.id })
			.from(documents)
			.where(
				and(
					eq(documents.id, input.documentId),
					eq(documents.userId, userId),
					isNull(documents.deletedAt)
				)
			)
			.for('update');
		if (!owned) return { ok: false, reason: 'missing' };
		const [share] = await tx
			.select()
			.from(documentPublications)
			.where(eq(documentPublications.documentId, input.documentId));
		if (!share) return { ok: false, reason: 'missing' };
		if (share.publishedAt.toISOString() !== input.sourceDate)
			return { ok: false, reason: 'conflict' };
		const [old] = await tx
			.select({ slug: blogPosts.slug })
			.from(blogPosts)
			.where(eq(blogPosts.documentId, input.documentId));
		if (old && old.slug !== input.slug) return { ok: false, reason: 'invalid' };
		const [taken] = await tx
			.select({ id: blogPosts.documentId })
			.from(blogPosts)
			.where(and(eq(blogPosts.userId, userId), eq(blogPosts.slug, input.slug)));
		if (taken && taken.id !== input.documentId) return { ok: false, reason: 'slugTaken' };
		const published = {
			title: share.title,
			excerpt: share.excerpt,
			bodyHtml: share.bodyHtml,
			plainText: documentHtmlToPlainText(share.bodyHtml),
			tags: input.tags,
			publishedAt: new Date()
		};
		await tx
			.insert(blogPosts)
			.values({ userId, documentId: input.documentId, slug: input.slug, ...published })
			.onConflictDoUpdate({ target: blogPosts.documentId, set: published });
		await tx
			.update(personalBlogs)
			.set({ revision: revision + 1 })
			.where(eq(personalBlogs.userId, userId));
		return { ok: true };
	});
}

export async function withdrawPost(
	db: Database,
	userId: string,
	revision: number,
	documentId: string
): Promise<Change> {
	return db.transaction(async (tx) => {
		const [blog] = await tx
			.update(personalBlogs)
			.set({ revision: revision + 1 })
			.where(and(eq(personalBlogs.userId, userId), eq(personalBlogs.revision, revision)))
			.returning({ id: personalBlogs.userId });
		if (!blog) return { ok: false, reason: 'conflict' };
		await tx
			.delete(blogPosts)
			.where(and(eq(blogPosts.userId, userId), eq(blogPosts.documentId, documentId)));
		return { ok: true };
	});
}

const publishedBlog = (slug: string) =>
	and(eq(personalBlogs.slug, slug), eq(personalBlogs.status, 'approved'), isNull(users.disabledAt));

export async function publicBlog(db: Database, slug: string) {
	const [blog] = await db
		.select({
			slug: personalBlogs.slug,
			name: personalBlogs.name,
			operator: personalBlogs.operator
		})
		.from(personalBlogs)
		.innerJoin(users, eq(users.id, personalBlogs.userId))
		.where(publishedBlog(slug));
	return blog;
}

export async function publicPost(db: Database, slug: string, post: string) {
	const [row] = await db
		.select({
			slug: blogPosts.slug,
			title: blogPosts.title,
			excerpt: blogPosts.excerpt,
			bodyHtml: blogPosts.bodyHtml,
			tags: blogPosts.tags,
			firstPublishedAt: blogPosts.firstPublishedAt,
			publishedAt: blogPosts.publishedAt
		})
		.from(blogPosts)
		.innerJoin(personalBlogs, eq(personalBlogs.userId, blogPosts.userId))
		.innerJoin(users, eq(users.id, personalBlogs.userId))
		.where(and(publishedBlog(slug), eq(blogPosts.slug, post)));
	return row;
}

export async function blogArchive(db: Database, slug: string, params: URLSearchParams) {
	const q = (params.get('q') ?? '').trim().slice(0, 200);
	const tag = (params.get('tag') ?? '').trim().slice(0, 80);
	const from = params.get('from') ?? '';
	const until = params.get('until') ?? '';
	const date = sql`(${blogPosts.firstPublishedAt} at time zone 'Europe/Berlin')::date`;
	const filters = { q, tag, from, until };
	const validDate = (value: string) =>
		!value || (/^\d{4}-\d{2}-\d{2}$/u.test(value) && parseCalendarDateValue(value).ok);
	const invalid = !validDate(from) || !validDate(until) || !!(from && until && from > until);
	const owner = db
		.select({ id: personalBlogs.userId })
		.from(personalBlogs)
		.innerJoin(users, eq(users.id, personalBlogs.userId))
		.where(publishedBlog(slug));
	const condition = and(
		inArray(blogPosts.userId, owner),
		invalid ? sql`false` : undefined,
		q
			? sql`(strpos(lower(${blogPosts.title}),lower(${q})) > 0 or strpos(lower(${blogPosts.plainText}),lower(${q})) > 0 or strpos(lower(${blogPosts.excerpt}),lower(${q})) > 0)`
			: undefined,
		tag ? sql`${tag} = ANY(${blogPosts.tags})` : undefined,
		!invalid && from ? sql`${date} >= ${from}::date` : undefined,
		!invalid && until ? sql`${date} <= ${until}::date` : undefined
	);
	const [{ total } = { total: 0 }] = await db
		.select({ total: count() })
		.from(blogPosts)
		.where(condition);
	const pages = Math.max(1, Math.ceil(total / BLOG_PAGE_SIZE));
	const page = Math.max(1, Math.min(pages, Math.trunc(Number(params.get('page'))) || 1));
	const posts = await db
		.select({
			slug: blogPosts.slug,
			title: blogPosts.title,
			excerpt: blogPosts.excerpt,
			tags: blogPosts.tags,
			firstPublishedAt: blogPosts.firstPublishedAt
		})
		.from(blogPosts)
		.where(condition)
		.orderBy(desc(blogPosts.firstPublishedAt), blogPosts.slug)
		.limit(BLOG_PAGE_SIZE)
		.offset((page - 1) * BLOG_PAGE_SIZE);
	return { filters, page, pages, posts, invalid };
}
