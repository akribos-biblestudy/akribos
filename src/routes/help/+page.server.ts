import { fail } from '@sveltejs/kit';
import { helpIndexData } from '$lib/help/search';
import { setHelpResponseHeaders } from '$lib/server/help/access';
import { answerForCurrentViewer } from '$lib/server/help/questions';
import { readHelpViewer } from '$lib/server/help/viewer';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, locals, setHeaders, request }) => {
	if (request.method !== 'POST') setHelpResponseHeaders(setHeaders);
	return helpIndexData(url.searchParams.get('q'), await readHelpViewer(locals.sessionId));
};

export const actions = {
	ask: async ({ request, locals, setHeaders }) => {
		setHelpResponseHeaders(setHeaders);
		const form = await request.formData();
		const question = form.get('example') ?? form.get('question');
		const study = form.get('task') === 'bibelfrage';
		if (typeof question !== 'string' || (!study && !question.trim()) || question.length > 500) {
			return fail(400, { message: 'Gib eine Frage mit höchstens 500 Zeichen ein.' });
		}
		return {
			question: question.trim(),
			answer: await answerForCurrentViewer(
				question.trim(),
				() => readHelpViewer(locals.sessionId),
				study
			)
		};
	}
} satisfies Actions;
