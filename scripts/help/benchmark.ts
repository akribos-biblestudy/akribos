import { z } from 'zod';
import { getHelpArticles } from '../../src/lib/help/catalog';
import {
	prepareSelection,
	HELP_MODEL,
	HELP_PROFILE,
	validateDecision
} from '../../src/lib/server/help/ai-selector';
export { HELP_MODEL, HELP_PROFILE };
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
	const prepared = prepareSelection(question, local);
	return {
		number: i + 1,
		question,
		expected,
		local: local.kind === 'guide' ? local.id : local.kind,
		prepared
	};
});
const ambiguous = cases.flatMap((item) =>
	item.prepared ? [{ ...item, prepared: item.prepared }] : []
);

export function batch() {
	return ambiguous.map(({ number, question, prepared }) => ({
		number,
		question,
		choices: ['unknown', 'outOfScope'],
		guides: prepared.candidates.map(({ id, title, steps, prerequisite }) => ({
			id,
			title,
			steps,
			prerequisite
		})),
		request: prepared.body
	}));
}

export function compare(input: unknown) {
	const predictions = new Map<number, string>();
	for (const row of z.array(z.looseObject({ number: z.int().positive() })).parse(input)) {
		const { number, ...raw } = row;
		const item = ambiguous.find((item) => item.number === number);
		if (!item || predictions.has(number))
			throw new Error(`Unbekannter oder doppelter Fall ${number}.`);
		const decision = validateDecision(raw, item.question, item.prepared.candidates);
		if (!decision) throw new Error(`Unzulässige Entscheidung für Fall ${number}.`);
		predictions.set(number, decision.kind === 'guide' ? decision.id : decision.kind);
	}
	if (predictions.size !== ambiguous.length)
		throw new Error('Das Ergebnis enthält nicht alle angebotenen Fälle.');
	function score(useModel: boolean, examples = cases) {
		let direct = 0,
			correct = 0;
		const errors: number[] = [];
		for (const item of examples) {
			const chosen = (useModel ? predictions.get(item.number) : null) ?? item.local;
			if (chosen !== 'outOfScope' && chosen !== 'unknown') {
				direct++;
				if (chosen === item.expected) correct++;
			}
			if (chosen !== item.expected) errors.push(item.number);
		}
		return {
			direct,
			correct,
			coverage: direct / examples.length,
			precision: direct ? correct / direct : 0,
			errors
		};
	}
	const local = score(false),
		combined = score(true);
	return {
		total: cases.length,
		compared: ambiguous.length,
		unclear: { local: score(false, ambiguous), combined: score(true, ambiguous) },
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
