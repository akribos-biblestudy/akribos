import { error, json } from '@sveltejs/kit';
import { getDb } from '$lib/server/db';
import { readBoundedBody, RequestBodyTooLargeError } from '$lib/server/http/bounded-form-data';
import { syncInput, syncReadingPlans } from '$lib/server/repositories/reading-plans';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request, url, setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store', vary: 'Cookie' });
	if (!locals.user || !locals.sessionId) error(401, 'Anmeldung erforderlich.');
	const site = request.headers.get('sec-fetch-site');
	if (request.headers.get('origin') !== url.origin || (site && site !== 'same-origin'))
		error(403, 'Ungültiger Ursprung.');
	if (
		request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
	)
		error(415, 'JSON erforderlich.');
	let body: unknown;
	try {
		body = JSON.parse(
			new TextDecoder('utf-8', { fatal: true }).decode(await readBoundedBody(request, 256 * 1024))
		);
	} catch (e) {
		if (e instanceof RequestBodyTooLargeError) error(413, 'Anfrage zu groß.');
		error(400, 'Ungültige Anfrage.');
	}
	const parsed = syncInput.safeParse(body);
	if (!parsed.success) error(400, 'Ungültige Leseplandaten.');
	const result = await syncReadingPlans(getDb(), locals.user.id, locals.sessionId, parsed.data);
	if (result.status !== 200) error(result.status, 'Lesepläne konnten nicht abgeglichen werden.');
	return json({
		owner: locals.user.id,
		revision: result.revision,
		through: result.through,
		library: result.library
	});
};
