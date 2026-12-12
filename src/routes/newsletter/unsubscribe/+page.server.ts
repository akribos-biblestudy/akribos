import { fail } from '@sveltejs/kit';
import { isUuid } from '$lib/server/documents/application';
import { unsubscribeByToken } from '$lib/server/news/posts';
import { getDb } from '$lib/server/db';

export function load({ url, setHeaders }) {
	setHeaders({
		'cache-control': 'private, no-store',
		'referrer-policy': 'strict-origin',
		'x-robots-tag': 'noindex, nofollow'
	});
	return { valid: isUuid(url.searchParams.get('token')) };
}

export const actions = {
	default: async ({ url }) => {
		const token = url.searchParams.get('token');
		if (!isUuid(token)) return fail(400, { error: 'Der Abmeldelink ist unvollständig.' });
		await unsubscribeByToken(getDb(), token);
		return { done: true };
	}
};
