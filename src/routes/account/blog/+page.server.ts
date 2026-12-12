import { fail } from '@sveltejs/kit';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { blogPosts, personalBlogs, documents, documentPublications } from '$lib/server/db/schema';
import {
	isUuid,
	parseRequiredRevision,
	requireDocumentUser,
	setPrivateNoStore,
	slugifyPublication
} from '$lib/server/documents/application';
import {
	publishPost,
	saveBlog,
	withdrawPost,
	type BlogFailure
} from '$lib/server/blogs/repository';

const textField = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
const revisionField = (form: FormData) => {
	const revision = parseRequiredRevision(form.get('revision'));
	return revision && revision < 2147483647 ? revision : null;
};
const failure = (reason: BlogFailure) =>
	fail(
		reason === 'conflict' || reason === 'slugTaken'
			? 409
			: reason === 'missing'
				? 404
				: reason === 'notApproved'
					? 403
					: 400,
		{ reason }
	);
export async function load({ locals, url, setHeaders }) {
	const user = requireDocumentUser(locals.user, url);
	setPrivateNoStore(setHeaders);
	const db = getDb();
	const [blog] = await db.select().from(personalBlogs).where(eq(personalBlogs.userId, user.id));
	const shares = await db
		.select({
			id: documents.id,
			title: documentPublications.title,
			sourceSlug: documentPublications.slug,
			sourceDate: documentPublications.publishedAt,
			postSlug: blogPosts.slug,
			tags: blogPosts.tags
		})
		.from(documents)
		.innerJoin(documentPublications, eq(documentPublications.documentId, documents.id))
		.leftJoin(blogPosts, eq(blogPosts.documentId, documents.id))
		.where(and(eq(documents.userId, user.id), isNull(documents.deletedAt)))
		.orderBy(desc(documentPublications.publishedAt), documents.id);
	return {
		blog,
		shares: shares.map((share) => ({ ...share, suggestedSlug: slugifyPublication(share.title) }))
	};
}
export const actions = {
	save: async ({ locals, url, request }) => {
		const user = requireDocumentUser(locals.user, url);
		const form = await request.formData();
		const rawRevision = form.get('revision');
		const revision = rawRevision === '0' ? 0 : revisionField(form);
		if (revision === null) return failure('invalid');
		if (form.get('confirm') !== 'yes') return failure('invalid');
		const result = await saveBlog(getDb(), user.id, revision, {
			name: textField(form, 'name'),
			slug: textField(form, 'slug'),
			operator: textField(form, 'operator')
		});
		return result.ok ? { saved: true } : failure(result.reason);
	},
	publish: async ({ locals, url, request }) => {
		const user = requireDocumentUser(locals.user, url);
		const form = await request.formData();
		const documentId = textField(form, 'documentId');
		const revision = revisionField(form);
		if (!revision) return failure('invalid');
		if (!isUuid(documentId) || form.get('confirm') !== 'yes') return failure('invalid');
		const tags = [
			...new Set(
				textField(form, 'tags')
					.split(',')
					.map((tag) => tag.trim())
					.filter(Boolean)
			)
		];
		const result = await publishPost(getDb(), user.id, revision, {
			documentId,
			sourceDate: textField(form, 'sourceDate'),
			slug: textField(form, 'slug'),
			tags
		});
		return result.ok ? { published: true } : failure(result.reason);
	},
	withdraw: async ({ locals, url, request }) => {
		const user = requireDocumentUser(locals.user, url);
		const form = await request.formData();
		const id = textField(form, 'documentId');
		const revision = revisionField(form);
		if (!revision) return failure('invalid');
		if (!isUuid(id)) return failure('invalid');
		const result = await withdrawPost(getDb(), user.id, revision, id);
		return result.ok ? { withdrawn: true } : failure(result.reason);
	}
};
