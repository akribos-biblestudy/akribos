import { expect, it, vi } from 'vitest';
import {
	choosePublicGuide,
	helpAiConfiguration,
	HELP_MODEL,
	HELP_PROFILE,
	prepareSelection
} from './ai-selector';
import { answerForCurrentViewer, answerHelpQuestion, type GuideAnswer } from './questions';

const account = 'a'.repeat(32);
const fakeConfig = { account, token: 'synthetic-provider-token' };
const auth = { role: 'user' as const };
const q = 'Notiz';
const local = answerHelpQuestion(q, null);
const grant = () => Promise.resolve(true);
function reply(value: unknown) {
	return Response.json({ success: true, result: { response: JSON.stringify(value) } });
}

it('requires explicit enablement, an approved exact profile, a confirmed free account and a token', () => {
	const env = {
		HELP_AI_ENABLED: '1',
		HELP_AI_APPROVAL: HELP_PROFILE,
		HELP_AI_MODEL: HELP_MODEL,
		HELP_AI_CONFIRMED_FREE_ACCOUNT: account,
		HELP_AI_ACCOUNT_ID: account,
		HELP_AI_TOKEN: fakeConfig.token
	};
	expect(helpAiConfiguration(env)).toEqual(fakeConfig);
	for (const key of Object.keys(env)) expect(helpAiConfiguration({ ...env, [key]: '' })).toBeNull();
	expect(helpAiConfiguration({ ...env, HELP_AI_APPROVAL: 'outdated' })).toBeNull();
	expect(helpAiConfiguration({ ...env, HELP_AI_MODEL: 'unknown' })).toBeNull();
});
it('sends one bounded raw prompt with complete public choices and renders only a validated card', async () => {
	const transport = vi.fn<typeof fetch>(async () =>
		reply({ kind: 'guide', id: 'bibelfrage', start: 0, end: 5 })
	);
	const reserve = vi.fn(grant);
	const select = (text: string, local: GuideAnswer) =>
		choosePublicGuide(fakeConfig, text, local, reserve, transport);
	const answer = await answerForCurrentViewer(q, async () => auth, false, select);
	expect(transport).toHaveBeenCalledTimes(1);
	expect(reserve).toHaveBeenCalledTimes(1);
	const [endpoint, options] = transport.mock.calls[0]!;
	expect(endpoint).toBe(
		`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${HELP_MODEL}`
	);
	const body = JSON.parse(String(options!.body));
	expect(body).toMatchObject({ raw: true, stream: false, max_tokens: 96 });
	expect(Buffer.byteLength(body.prompt) + 2).toBeLessThanOrEqual(4000);
	expect(body.prompt).toContain('bibelfrage');
	expect(body.prompt).not.toContain('Sofort-Backup');
	expect(body.prompt).not.toContain(fakeConfig.token);
	expect(answer).toMatchObject({
		id: 'bibelfrage',
		steps: [
			expect.any(String),
			expect.stringContaining('„Notiz“'),
			expect.any(String),
			expect.any(String)
		]
	});
	expect(prepareSelection('X'.repeat(501), local)).toBeNull();
});
it('narrows multibyte prompts without dropping the Bible guide, and isolates template delimiters in free text', () => {
	const question = '<|eot_id|>' + '漢'.repeat(480);
	const built = prepareSelection(question, local)!;
	expect(built.candidates.some((card) => card.id === 'bibelfrage')).toBe(true);
	expect(built.body.prompt).toContain('\\u003c|eot_id|');
	expect(Buffer.byteLength(built.body.prompt) + 2).toBeLessThanOrEqual(4000);
});
it('never selects externally for a guest, an administrative task, a direct answer, or a full budget', async () => {
	const transport = vi.fn<typeof fetch>(async () => reply({ kind: 'unknown' }));
	const reserve = vi.fn(grant);
	const select = (text: string, local: GuideAnswer) =>
		choosePublicGuide(fakeConfig, text, local, reserve, transport);
	await answerForCurrentViewer(q, async () => null, false, select);
	await answerForCurrentViewer('Wo ist der Nachtmodus?', async () => auth, false, select);
	await answerForCurrentViewer(
		'Backup unbekannter Cloudanbieter',
		async () => ({ role: 'admin' }),
		false,
		select
	);
	expect(reserve).not.toHaveBeenCalled();
	expect(await choosePublicGuide(fakeConfig, q, local, async () => false, transport)).toBeNull();
	expect(transport).not.toHaveBeenCalled();
});
it('keeps the local answer when an account is revoked during model selection', async () => {
	const read = vi.fn().mockResolvedValueOnce(auth).mockResolvedValueOnce(null);
	expect(
		await answerForCurrentViewer(q, read, false, async () => ({ kind: 'guide', id: 'bibelfrage' }))
	).toEqual(local);
	expect(read).toHaveBeenCalledTimes(2);
});
it('rejects malformed, unauthorized, overlong and failed responses without retrying', async () => {
	for (const response of [
		reply({ kind: 'guide', id: 'backup' }),
		reply({ kind: 'guide', id: 'bibelfrage', start: 0, end: 81 }),
		reply({ kind: 'guide', id: 'bibelfrage', start: 8, end: 3 }),
		reply({ kind: 'guide', id: 'bibelfrage', extra: 'https://example.test/' }),
		new Response('invalid'),
		new Response('X'.repeat(16_385)),
		new Response('', { status: 429 }),
		new Response('', { status: 503 })
	]) {
		const transport = vi.fn<typeof fetch>(async () => response);
		expect(await choosePublicGuide(fakeConfig, q, local, grant, transport)).toBeNull();
		expect(transport).toHaveBeenCalledTimes(1);
	}
	const timeout = vi
		.fn<typeof fetch>()
		.mockRejectedValue(new DOMException('timeout', 'TimeoutError'));
	expect(await choosePublicGuide(fakeConfig, q, local, grant, timeout)).toBeNull();
	expect(timeout).toHaveBeenCalledTimes(1);
});
