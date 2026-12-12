import { getHelpArticles } from '$lib/help/catalog';
import { helpHref } from '$lib/help/links';
import { searchHelpText } from '$lib/help/search';
import type { HelpArticle } from '$lib/help/types';
import type { HelpViewer } from './access';
import type { GuideCard } from './guide-cards';
import { matchGuides } from './guide-matching';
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
	const match = matchGuides(question, articles, study);
	if (match.kind === 'outOfScope') return { kind: 'outOfScope', links: [] };
	if (match.kind === 'guide') {
		return renderCard(
			match.card,
			articles,
			match.card.id === 'bibelfrage' ? bibleTopic(question) : undefined
		);
	}
	const { query, ranked } = match;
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
		const hits = searchHelpText(query.join(' '), articles);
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
