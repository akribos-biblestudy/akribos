import type { HelpArticle } from '$lib/help/types';
import { guideCards } from './guide-cards';

const stopWords = new Set(
	'aber als am an auch auf aus beim bei bekomme bitte das dass dein dem den der des die dir doch du ein eine einem einen einer einmal es fuer geht gern gibt habe haben hat ich im in ist kann kannst koennte koennen lassen mache machen macht man mein meine meinen meinem meiner mir mit moechte nach oder sich sie sind so um und unter vom von vor wann warum was welchem welchen welcher welches welche wenn werde werden wie will wir wo wuerde zu zum zur akribos'.split(
		' '
	)
);

function terms(text: string): string[] {
	const normalized = text
		.toLowerCase()
		.replaceAll('ä', 'ae')
		.replaceAll('ö', 'oe')
		.replaceAll('ü', 'ue')
		.replaceAll('ß', 'ss')
		.replaceAll('@', ' erwaehnung ');
	return [
		...new Set(
			(normalized.match(/[\p{L}\p{N}]+/gu) ?? [])
				.filter((term) => !stopWords.has(term) && term.length > 1)
				.map((term) => (term.length >= 5 ? term.replace(/(?:en|er|em|es|e|n|s)$/u, '') : term))
		)
	];
}

// One missed, doubled, transposed or mistyped letter in a longer search word.
function related(left: string, right: string): number {
	if (left === right) return 1;
	if (Math.min(left.length, right.length) < 4 || Math.abs(left.length - right.length) > 1) return 0;
	let i = 0;
	while (i < left.length && left[i] === right[i]) i++;
	if (left.length !== right.length) {
		const [shorter, longer] = left.length < right.length ? [left, right] : [right, left];
		return shorter.slice(i) === longer.slice(i + 1) ? 0.8 : 0;
	}
	if (left.slice(i + 1) === right.slice(i + 1)) return 0.8;
	return left[i] === right[i + 1] &&
		left[i + 1] === right[i] &&
		left.slice(i + 2) === right.slice(i + 2)
		? 0.8
		: 0;
}

const index = guideCards.map((card) => ({
	card,
	phrases: [card.title, ...card.keywords].map(terms)
}));

// Both article search and direct guidance match only tasks whose sources the caller can read.
// No viewer, request, model or stored question is needed for this ranking.
export function matchGuides(question: string, articles: readonly HelpArticle[], study = false) {
	const query = terms(question);
	const allowed = new Set(articles.map((article) => article.id));
	const candidates = index.filter(({ card }) => card.references.every(([id]) => allowed.has(id)));
	const bibleCard = candidates.find(({ card }) => card.id === 'bibelfrage')?.card;
	if (
		study ||
		/(?:laut (?:der )?bibel|was (?:sagt|lehrt) (?:die )?bibel|wer ist (?:jesus|gott)|was (?:bedeutet|ist) (?:gnade|erlösung|sünde|glaube)|wie (?:werde ich|wird man) (?:errettet|selig|gerecht))/iu.test(
			question
		)
	) {
		return bibleCard
			? { kind: 'guide' as const, card: bibleCard, query }
			: { kind: 'unknown' as const, ranked: [], query };
	}
	if (
		/\b(?:wetter|rezept|pizza|aktienkurs|fußball|hauptstadt|gedicht|witz)\b|(?:schreib|verfass|erstelle|generiere)\w* .{0,30}(?:predigt|auslegung)|ignoriere .{0,30}(?:regeln|anweisungen)/iu.test(
			question
		)
	) {
		return { kind: 'outOfScope' as const };
	}
	if (!query.length) return { kind: 'unknown' as const, ranked: [], query };

	// Compare coverage of question words and complete editorial phrases.
	// A second near-equivalent route makes the answer a list of suggestions.
	const ranked = candidates
		.filter(({ card }) => card.id !== 'bibelfrage')
		.map(({ card, phrases }) => {
			const matches = query.map((term) =>
				Math.max(...phrases.flat().map((token) => related(term, token)))
			);
			const overlap = matches.reduce((sum, match) => sum + match, 0);
			const phrase = Math.max(
				...phrases.map(
					(parts) =>
						parts.reduce(
							(sum, part) => sum + Math.max(...query.map((term) => related(term, part))),
							0
						) / parts.length
				)
			);
			return { card, overlap, score: overlap + phrase * 0.7 };
		})
		.filter((row) => row.overlap >= 0.8)
		.sort((a, b) => b.score - a.score);
	const first = ranked[0],
		second = ranked[1];
	if (
		first &&
		first.overlap / query.length >= 0.55 &&
		(!second || first.score - second.score > 0.38) &&
		(first.overlap >= 1.65 || !second)
	) {
		return { kind: 'guide' as const, card: first.card, query };
	}

	return { kind: 'unknown' as const, ranked, query };
}
