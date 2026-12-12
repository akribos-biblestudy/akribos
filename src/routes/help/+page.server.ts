import { fail } from '@sveltejs/kit';
import { helpIndexData } from '$lib/help/search';
import { setHelpResponseHeaders } from '$lib/server/help/access';
import { answerForCurrentViewer } from '$lib/server/help/questions';
import { config } from '$lib/server/config';
import { getDb } from '$lib/server/db';
import { choosePublicGuide, helpAiConfiguration } from '$lib/server/help/ai-selector';
import { reserveHelpBudget } from '$lib/server/help/ai-budget';
import { readHelpViewer } from '$lib/server/help/viewer';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, locals, setHeaders, request }) => {
	// GET inherits the role just authenticated by the request hook. A native
	// form POST renders the page again after its action; refresh that role too.
	const viewer = request.method === 'POST' ? await readHelpViewer(locals.sessionId) : locals.user;
	if (request.method !== 'POST') setHelpResponseHeaders(setHeaders);
	return helpIndexData(url.searchParams.get('q'), viewer);
};

// Keep previously opened question forms working. The unified GET search always runs locally.
export const actions = {
	ask: async ({ request, locals, setHeaders, getClientAddress }) => {
		setHelpResponseHeaders(setHeaders);
		const form = await request.formData();
		const question = form.get('example') ?? form.get('question');
		const study = form.get('task') === 'bibelfrage';
		if (typeof question !== 'string' || (!study && !question.trim()) || question.length > 500) {
			return fail(400, { message: 'Gib eine Frage mit höchstens 500 Zeichen ein.' });
		}
		const ai = form.get('ai') === 'cloudflare' ? helpAiConfiguration() : null;
		const accountId = locals.user?.id;
		return {
			question: question.trim(),
			answer: await answerForCurrentViewer(
				question.trim(),
				() => readHelpViewer(locals.sessionId),
				study,
				ai && accountId
					? (text, local) =>
							choosePublicGuide(ai, text, local, (neurons) =>
								reserveHelpBudget(
									getDb(),
									accountId,
									getClientAddress(),
									config().SESSION_SECRET,
									neurons
								)
							)
					: undefined
			)
		};
	}
} satisfies Actions;
