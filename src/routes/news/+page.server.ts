import { fail, redirect } from '@sveltejs/kit';
import { getDb } from '$lib/server/db';
import { isUuid } from '$lib/server/documents/application';
import {
	markNewsRead,
	newsPage,
	NEWS_PAGE_SIZE,
	requestedPage,
	setSubscription
} from '$lib/server/news/posts';

function userId(locals: App.Locals) {
	if (!locals.user) redirect(303, '/login?redirectTo=%2Fnews');
	return locals.user.id;
}

export async function load({ locals, url, request }) {
	const entry = url.searchParams.get('entry');
	// The native screen assumes a signed-in account and offers subscription and read actions.
	const user =
		request.headers.get('x-akribos-app') === '1' ? userId(locals) : (locals.user?.id ?? null);
	return newsPage(
		getDb(),
		user,
		requestedPage(url.searchParams.get('page')),
		isUuid(entry) ? entry : null
	);
}

export const actions = {
	read: async ({ locals, request }) => {
		const user = userId(locals);
		const id = (await request.formData()).get('id');
		if (!isUuid(id)) return fail(400, { error: 'Ungültiger Beitrag.' });
		await markNewsRead(getDb(), user, id);
		return { ok: true };
	},
	readPage: async ({ locals, request }) => {
		const user = userId(locals);
		const ids = (await request.formData()).getAll('id');
		if (!ids.length || ids.length > NEWS_PAGE_SIZE || !ids.every(isUuid))
			return fail(400, { error: 'Ungültige Beiträge.' });
		await markNewsRead(getDb(), user, ids);
		return { ok: true };
	},
	subscription: async ({ locals, request }) => {
		const user = userId(locals);
		const value = (await request.formData()).get('subscribed');
		if (value !== 'false' && value !== 'true') return fail(400, { error: 'Ungültige Auswahl.' });
		await setSubscription(getDb(), user, value === 'true');
		return { ok: true };
	}
};
