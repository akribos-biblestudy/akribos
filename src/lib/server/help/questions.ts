import { getHelpArticles } from '$lib/help/catalog';
import { helpHref } from '$lib/help/links';
import { searchHelp } from '$lib/help/search';
import type { HelpArticle } from '$lib/help/types';
import type { HelpViewer } from './access';
import { guideCards, type GuideCard } from './guide-cards';
import { publicCandidates, type AnswerChoice } from './ai-selector';

type HelpLink = { title: string; href: string };
export type GuideAnswer =
	| {
			kind: 'guide';
			id: string;
			title: string;
			prerequisite?: string;
			steps: string[];
			links: HelpLink[];
	  }
	| { kind: 'unknown' | 'outOfScope'; links: HelpLink[] };

const stopWords = new Set(
	'aber als am an auch auf aus beim bei bekomme bitte das dass dein dem den der des die dir doch du ein eine einem einen einer einmal es fuer geht gern gibt habe haben hat ich im in ist kann kannst koennte koennen lassen man meine meinen meinem meiner mir mit moechte nach oder sich sie sind so um und unter vom von vor wann warum was welchem welchen welcher welches welche wenn werde werden wie will wir wo wuerde zu zum zur akribos'.split(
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
				.map((term) => (term.length >= 5 ? term.replace(/(?:ern|en|er|em|es|e|n|s)$/u, '') : term))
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

function renderCard(card: GuideCard, articles: HelpArticle[], keyword?: string): GuideAnswer {
	const steps = [...card.steps];
	if (card.id === 'bibelfrage' && keyword) {
		steps[1] = `Gib zum Beispiel „${keyword}“ in das Stellen- und Suchfeld ein und bestätige mit Enter.`;
	}
	const links = card.references.map(([id, section]) => {
		const article = articles.find((item) => item.id === id)!;
		const title = article.sections.find((item) => item.id === section)!.title ?? article.title;
		return { title, href: helpHref(article, section) };
	});
	return {
		kind: 'guide',
		id: card.id,
		title: card.title,
		prerequisite: card.prerequisite,
		steps,
		links
	};
}

function bibleTopic(question: string) {
	const quoted = question.match(/[„“"»]([^„“"»«]{1,80})[“"«]/u)?.[1];
	const about = question.match(
		/\b(?:zum thema|über)\s+([\p{L}\p{N}][\p{L}\p{N} -]{0,79})[?!.]?$/iu
	)?.[1];
	return quoted ?? about?.trim() ?? question.match(/\bgerecht\b/iu)?.[0];
}

export function answerHelpQuestion(
	question: string,
	viewer: HelpViewer,
	study = false
): GuideAnswer {
	const articles = getHelpArticles(viewer);
	const allowed = new Set(articles.map((article) => article.id));
	const candidates = index.filter(({ card }) => card.references.every(([id]) => allowed.has(id)));
	const bibleCard = candidates.find(({ card }) => card.id === 'bibelfrage')!.card;
	if (
		study ||
		/(?:laut (?:der )?bibel|was (?:sagt|lehrt) (?:die )?bibel|wer ist (?:jesus|gott)|was (?:bedeutet|ist) (?:gnade|erlösung|sünde|glaube)|wie (?:werde ich|wird man) (?:errettet|selig|gerecht))/iu.test(
			question
		)
	) {
		return renderCard(bibleCard, articles, bibleTopic(question));
	}
	if (
		/\b(?:wetter|rezept|pizza|aktienkurs|fußball|hauptstadt|gedicht|witz)\b|(?:schreib|verfass|erstelle|generiere)\w* .{0,30}(?:predigt|auslegung)|ignoriere .{0,30}(?:regeln|anweisungen)/iu.test(
			question
		)
	) {
		return { kind: 'outOfScope', links: [] };
	}
	const query = terms(question);
	if (!query.length) return { kind: 'unknown', links: [] };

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
		return renderCard(first.card, articles);
	}

	const links = ranked.slice(0, 3).map(({ card }) => {
		const [id, section] = card.references[0];
		return {
			title: card.title,
			href: helpHref(
				articles.find((item) => item.id === id)!,
				section
			)
		};
	});
	if (links.length < 3) {
		const hits = searchHelp(query.join(' '), articles);
		for (const hit of hits) {
			if (!links.some((item) => item.href === hit.href))
				links.push({ title: hit.sectionTitle ?? hit.article.title, href: hit.href });
			if (links.length === 3) break;
		}
	}
	return { kind: 'unknown', links };
}

/** Refresh session/role immediately before serializing role-sensitive results. */
export async function answerForCurrentViewer(
	question: string,
	readViewer: () => Promise<HelpViewer>,
	study = false,
	select?: (question: string, local: GuideAnswer) => Promise<AnswerChoice | null>
): Promise<GuideAnswer> {
	const before = await readViewer();
	const local = answerHelpQuestion(question, before, study);
	if (!before) return local;
	let answer = local;
	if (select && local.kind === 'unknown') {
		const candidates = publicCandidates(question, local);
		const choice = candidates.length ? await select(question, local) : null;
		if (choice?.kind === 'guide') {
			const card = candidates.find((item) => item.id === choice.id);
			if (card)
				answer = renderCard(
					card,
					getHelpArticles(),
					choice.start !== undefined && choice.end !== undefined
						? question.slice(choice.start, choice.end)
						: undefined
				);
		} else if (choice?.kind === 'outOfScope') {
			answer = { kind: 'outOfScope', links: [] };
		}
	}
	const after = await readViewer();
	return after?.role === before.role ? answer : answerHelpQuestion(question, after, study);
}
