import { error, fail } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { personalBlogs } from '$lib/server/db/schema';
import { isUuid, setPrivateNoStore } from '$lib/server/documents/application';
export async function load({ locals, setHeaders }) {
	if (locals.user?.role !== 'admin') error(403);
	setPrivateNoStore(setHeaders);
	return {
		blogs: await getDb()
			.select()
			.from(personalBlogs)
			.orderBy(personalBlogs.status, personalBlogs.name)
	};
}
export const actions = {
	moderate: async ({ locals, request }) => {
		if (locals.user?.role !== 'admin') error(403);
		const form = await request.formData();
		const id = String(form.get('id'));
		const status = form.get('status');
		const revision = Number(form.get('revision'));
		if (
			!isUuid(id) ||
			!Number.isSafeInteger(revision) ||
			revision < 1 ||
			revision > 2147483646 ||
			(status !== 'approved' && status !== 'suspended')
		)
			return fail(400, { error: 'Ungültige Eingabe.' });
		const [updated] = await getDb()
			.update(personalBlogs)
			.set({ status, revision: revision + 1 })
			.where(and(eq(personalBlogs.userId, id), eq(personalBlogs.revision, revision)))
			.returning({ id: personalBlogs.userId });
		return updated
			? { saved: true }
			: fail(409, { error: 'Der Blog wurde inzwischen geändert. Bitte Angaben erneut prüfen.' });
	}
};
