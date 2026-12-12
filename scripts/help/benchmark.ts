import { z } from 'zod';
import { getHelpArticles } from '../../src/lib/help/catalog';
import { helpHref } from '../../src/lib/help/links';
import { guideCards } from '../../src/lib/server/help/guide-cards';
import { answerHelpQuestion } from '../../src/lib/server/help/questions';
import { tasks, boundaries } from './corpus';

// Never read live questions or accounts. Withhold the expected IDs and all admin
// questions/cards from the blinded batch exported for evaluating a replacement.
const articles = getHelpArticles();
const publicCards = guideCards.filter((card) =>
	card.references.every(([id]) => articles.some((article) => article.id === id))
);
const cases = [
	...tasks
		.filter(([id]) => publicCards.some((card) => card.id === id))
		.flatMap(([expected, questions]) => questions.map((question) => ({ expected, question }))),
	...boundaries.map(([expected, question]) => ({ expected, question })),
	{ expected: 'bibelfrage', question: 'Wie wird man laut Bibel gerecht?' }
].map(({ question, expected }, i) => {
	const local = answerHelpQuestion(question, null);
	const candidates = publicCards.filter(
		(card) =>
			card.id === 'bibelfrage' ||
			card.references.some(([id, section]) =>
				local.links.some(
					(link) =>
						link.href ===
						helpHref(
							articles.find((article) => article.id === id)!,
							section
						)
				)
			)
	);
	return {
		number: i + 1,
		question,
		expected,
		local: local.kind === 'guide' ? local.id : local.kind,
		candidates
	};
});
const ambiguous = cases.filter((item) => item.local === 'unknown' && item.question.trim());

export function batch() {
	return ambiguous.map(({ number, question, candidates }) => ({
		number,
		question,
		choices: ['unknown', 'outOfScope'],
		guides: candidates.map(({ id, title, steps, prerequisite }) => ({
			id,
			title,
			prerequisite,
			steps
		}))
	}));
}

const decisionSchema = z.array(
	z.discriminatedUnion('kind', [
		z.strictObject({ number: z.int().positive(), kind: z.literal('guide'), id: z.string() }),
		z.strictObject({ number: z.int().positive(), kind: z.enum(['unknown', 'outOfScope']) })
	])
);

export function compare(input: unknown) {
	const predictions = new Map<number, string>();
	for (const decision of decisionSchema.parse(input)) {
		const item = ambiguous.find((item) => item.number === decision.number);
		if (!item || predictions.has(decision.number))
			throw new Error(`Unbekannter oder doppelter Fall ${decision.number}.`);
		if (decision.kind === 'guide' && !item.candidates.some((card) => card.id === decision.id))
			throw new Error(`Unzulässige Karte für Fall ${decision.number}.`);
		predictions.set(decision.number, decision.kind === 'guide' ? decision.id : decision.kind);
	}
	if (predictions.size !== ambiguous.length)
		throw new Error('Das Ergebnis enthält nicht alle angebotenen Fälle.');
	function score(useModel: boolean) {
		let direct = 0,
			correct = 0;
		const errors: number[] = [];
		for (const item of cases) {
			const chosen = (useModel ? predictions.get(item.number) : null) ?? item.local;
			if (chosen !== 'outOfScope' && chosen !== 'unknown') {
				direct++;
				if (chosen === item.expected) correct++;
			}
			if (chosen !== item.expected) errors.push(item.number);
		}
		return { direct, correct, precision: direct ? correct / direct : 0, errors };
	}
	const local = score(false),
		combined = score(true);
	return {
		total: cases.length,
		compared: ambiguous.length,
		local,
		combined,
		benefit:
			cases.every(
				(item) =>
					!['unknown', 'outOfScope', 'bibelfrage'].includes(item.expected) ||
					(predictions.get(item.number) ?? item.local) === item.expected
			) &&
			combined.precision >= local.precision &&
			combined.correct > local.correct &&
			combined.errors.length < local.errors.length
	};
}
