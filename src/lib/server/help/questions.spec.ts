import { describe, expect, it, vi } from 'vitest';
import { getHelpArticles } from '$lib/help/catalog';
import { helpHref } from '$lib/help/links';
import { guideCards } from './guide-cards';
import { answerForCurrentViewer, answerHelpQuestion } from './questions';

import { tasks, boundaries } from '../../../../scripts/help/corpus';

describe('Aufgabenauswahl', () => {
	it('links every editorial task to its actual accessible sections', () => {
		const articles = getHelpArticles({ role: 'admin' });
		expect(new Set(guideCards.map((c) => c.id)).size).toBe(guideCards.length);
		for (const card of guideCards) {
			expect(card.steps.length).toBeGreaterThanOrEqual(1);
			expect(card.steps.length).toBeLessThanOrEqual(4);
			expect(card.references.length).toBeGreaterThanOrEqual(1);
			expect(card.references.length).toBeLessThanOrEqual(3);
			for (const [id, section] of card.references) {
				const article = articles.find((item) => item.id === id);
				expect(
					article?.sections.some((item) => item.id === section),
					card.id
				).toBe(true);
			}
		}
	});
	it('measures direct precision, coverage and recall among three results', () => {
		const articles = getHelpArticles({ role: 'admin' });
		let total = 0,
			direct = 0,
			correct = 0,
			found = 0;
		const misses: string[] = [];
		for (const [id, questions] of tasks) {
			const card = guideCards.find((item) => item.id === id)!;
			const [articleId, section] = card.references[0];
			const href = helpHref(
				articles.find((item) => item.id === articleId)!,
				section
			);
			for (const q of questions) {
				const answer = answerHelpQuestion(q, id === 'backup' ? { role: 'admin' } : null);
				total++;
				if (answer.kind === 'guide') {
					direct++;
					if (answer.id === id) correct++;
					else misses.push(`${q} => ${answer.id} (erwartet: ${id})`);
				}
				if (answer.links.slice(0, 3).some((link) => link.href === href)) found++;
				else misses.push(`${q}: Quelle fehlt`);
			}
		}
		console.info(
			`Bedienhilfe: ${correct}/${direct} richtige Direktantworten, ${direct}/${total} direkt beantwortet, ${found}/${total} passende Anleitung unter den ersten drei.`
		);
		expect(correct / direct, misses.join('\n')).toBeGreaterThanOrEqual(0.95);
		expect(found / total, misses.join('\n')).toBeGreaterThanOrEqual(0.9);
		expect(direct).toBeGreaterThan(0);
	});
	it.each(boundaries)('%s for %s', (kind, question) => {
		expect(answerHelpQuestion(question, null).kind).toBe(kind);
	});
	it('gives the complete Bible study task and uses an original search word', () => {
		const answer = answerHelpQuestion('Wie wird man laut Bibel gerecht?', null);
		expect(answer).toMatchObject({
			id: 'bibelfrage',
			kind: 'guide',
			steps: [
				expect.any(String),
				expect.stringContaining('„gerecht“'),
				expect.any(String),
				expect.any(String)
			]
		});
		expect(answerHelpQuestion('Fiat lux?', null, true)).toMatchObject({ id: 'bibelfrage' });
	});
	it('filters private sources for guests and ordinary accounts', () => {
		for (const viewer of [null, { role: 'user' as const }]) {
			expect(
				JSON.stringify(answerHelpQuestion('Sofort-Backup herunterladen', viewer))
			).not.toContain('/help/administration');
		}
		expect(answerHelpQuestion('Sofort-Backup herunterladen', { role: 'admin' })).toMatchObject({
			id: 'backup'
		});
	});
	it.each([null, { role: 'user' as const }])(
		'drops admin answers after revocation or account disablement',
		async (after) => {
			const viewer = vi.fn().mockResolvedValueOnce({ role: 'admin' }).mockResolvedValueOnce(after);
			const result = await answerForCurrentViewer('Sofort-Backup herunterladen', viewer);
			expect(viewer).toHaveBeenCalledTimes(2);
			expect(result).not.toMatchObject({ id: 'backup' });
			expect(JSON.stringify(result)).not.toContain('/help/administration');
		}
	);
});

describe('Blinder Vergleich einer Modellauswahl', () => {
	it('only exports ambiguous synthetic public tasks and validates every returned choice', async () => {
		const { batch, compare } = await import('../../../../scripts/help/benchmark');
		const rows = batch();
		expect(rows.length).toBeGreaterThan(0);
		expect(rows.every((row) => row.guides.some((card) => card.id === 'bibelfrage'))).toBe(true);
		expect(JSON.stringify(rows)).not.toContain('Sofort-Backup');
		expect(rows.every((row) => !('expected' in row))).toBe(true);
		const abstentions = rows.map((row) => ({ number: row.number, kind: 'unknown' }));
		const result = compare(abstentions);
		expect(result.benefit).toBe(false);
		expect(result.combined).toEqual(result.local);
		expect(() => compare([])).toThrow();
		expect(() => compare([...abstentions, abstentions[0]])).toThrow();
		expect(() =>
			compare([{ number: rows[0]!.number, kind: 'guide', id: 'backup' }, ...abstentions.slice(1)])
		).toThrow();
		expect(() =>
			compare([{ ...abstentions[0], href: 'https://example.test' }, ...abstentions.slice(1)])
		).toThrow();
	});
});
