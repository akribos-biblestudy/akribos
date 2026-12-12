import { randomUUID } from 'node:crypto';
import { fail } from '@sveltejs/kit';
import { config } from '$lib/server/config';
import { mailSender } from '$lib/server/mail';
import { getDb } from '$lib/server/db';
import { newsPosts } from '$lib/server/db/schema';
import { isUuid } from '$lib/server/documents/application';
import { listAdminNews, requestedPage } from '$lib/server/news/posts';
import {
	newsletterTransportAvailable,
	queueNewsletter,
	retryRejected
} from '$lib/server/news/delivery';

export async function load({ url }) {
	return {
		...(await listAdminNews(getDb(), requestedPage(url.searchParams.get('page')))),
		submissionId: randomUUID(),
		newsletter: { sender: mailSender(), origin: config().ORIGIN },
		mailAvailable: newsletterTransportAvailable()
	};
}

async function compose(request: Request, preview: boolean) {
	const form = await request.formData();
	const id = form.get('id');
	const title = String(form.get('title') ?? '').trim();
	const body = String(form.get('body') ?? '').trim();
	if (
		!isUuid(id) ||
		!title ||
		title.length > 150 ||
		/[\r\n]/.test(title) ||
		!body ||
		body.length > 12000
	)
		return fail(400, {
			error:
				'Bitte einen einzeiligen Titel (max. 150 Zeichen) und einen Beitrag (max. 12.000 Zeichen) eingeben.',
			title,
			body
		});
	if (preview) return { title, body };
	await getDb().insert(newsPosts).values({ id, title, body }).onConflictDoNothing();
	return { message: 'Der Beitrag wurde in Web und App veröffentlicht.' };
}

export const actions = {
	preview: ({ request }) => compose(request, true),
	publish: ({ request }) => compose(request, false),
	send: async ({ request }) => {
		const form = await request.formData();
		const id = form.get('id');
		if (!isUuid(id) || form.get('confirm') !== 'yes')
			return fail(400, { error: 'Bitte bestätige den Newsletter-Versand.' });
		if (!newsletterTransportAvailable())
			return fail(503, { error: 'Der Mailversand ist nicht eingerichtet.' });
		const queued = await queueNewsletter(getDb(), id);
		return {
			message: queued
				? 'Der Newsletter-Versand wurde eingeplant.'
				: 'Für diesen Beitrag kann kein weiterer Versand gestartet werden.'
		};
	},
	retry: async ({ request }) => {
		const id = (await request.formData()).get('id');
		if (!isUuid(id) || !newsletterTransportAvailable())
			return fail(400, { error: 'Wiederholung ist nicht möglich.' });
		await retryRejected(getDb(), id);
		return { message: 'Abgelehnte Nachrichten wurden für einen erneuten Versuch eingeplant.' };
	}
};
