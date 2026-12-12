import { getHelpArticles, getHelpTopics } from './catalog';
import { helpHref } from './links';
import type { HelpArticle, HelpSection } from './types';
import type { HelpViewer } from '$lib/server/help/access';
import { matchGuides } from '$lib/server/help/guide-matching';

export const MAX_HELP_QUERY_LENGTH = 160;

function normalize(value: string): string {
	return value
		.toLocaleLowerCase('de')
		.replace(/ä/g, 'ae')
		.replace(/ö/g, 'oe')
		.replace(/ü/g, 'ue')
		.replace(/ß/g, 'ss')
		.normalize('NFD')
		.replace(/\p{M}/gu, '');
}

/** This is search indexing of trusted editorial HTML, not an HTML sanitizer. */
export function helpPlainText(html: string): string {
	return html
		.replace(/<[^>]*>/g, ' ')
		.replace(/&amp;/g, '&')
		.replace(/&nbsp;/g, ' ')
		.replace(/&quot;/g, '"')
		.replace(/\s+/g, ' ')
		.trim();
}

export function helpQuery(value: string | null): string {
	return (value ?? '').trim().slice(0, MAX_HELP_QUERY_LENGTH);
}

export interface HelpSearchResult {
	article: Pick<
		HelpArticle,
		'id' | 'path' | 'title' | 'description' | 'audience' | 'icon' | 'level'
	>;
	href: string;
	excerpt: string;
	sectionTitle: string | null;
}

function resultFor(
	article: HelpArticle,
	hrefFor: typeof helpHref,
	section?: HelpSection
): HelpSearchResult {
	const { id, description, title, audience, icon, level } = article;
	const path = hrefFor(article);
	const text = section ? helpPlainText(section.html) : description;
	return {
		article: { id, path, description, title, audience, icon, level },
		href: section ? hrefFor(article, section.id) : path,
		excerpt: text.length > 240 ? `${text.slice(0, 237).trimEnd()}…` : text,
		sectionTitle: section?.title ?? null
	};
}

/** Strict all-term search is also the fallback for the standalone question matcher. */
export function searchHelpText(
	query: string,
	articles = getHelpArticles(),
	hrefFor = helpHref,
	preferVisible = false
): HelpSearchResult[] {
	const terms = [
		...new Set(
			normalize(helpQuery(query))
				.split(/[^\p{L}\p{N}]+/u)
				.filter(Boolean)
		)
	];
	if (terms.length === 0) return [];
	return articles
		.map((article, order) => {
			const title = normalize(article.title);
			const description = normalize(article.description);
			const keywords = normalize(article.keywords.join(' '));
			const sections = article.sections.map((section) => ({
				...section,
				normalized: normalize(
					`${section.title ?? ''} ${helpPlainText(section.html)} ${section.screenshot?.caption ?? ''}`
				)
			}));
			const body = sections.map((section) => section.normalized).join(' ');
			if (!terms.every((term) => `${title} ${description} ${keywords} ${body}`.includes(term)))
				return null;
			const score = terms.reduce(
				(total, term) =>
					total +
					(title.includes(term) ? 12 : 0) +
					(description.includes(term) ? 5 : 0) +
					(keywords.includes(term) ? 3 : 0) +
					(body.includes(term) ? 1 : 0),
				0
			);
			const section = [...sections].sort(
				(a, b) =>
					terms.filter((term) => b.normalized.includes(term)).length -
					terms.filter((term) => a.normalized.includes(term)).length
			)[0];
			const titleMatch = terms.every((term) => title.includes(term) || description.includes(term));
			const result = resultFor(article, hrefFor, titleMatch ? undefined : section);
			// Break ties among related articles in favour of results where the
			// reader can see the matching words directly in the heading or snippet.
			const visible = preferVisible
				? normalize(`${result.sectionTitle ?? ''} ${result.excerpt}`)
				: '';
			return {
				order,
				score,
				result,
				matches: terms.filter((term) => visible.includes(term)).length
			};
		})
		.filter((item) => item !== null)
		.sort((a, b) => b.score - a.score || b.matches - a.matches || a.order - b.order)
		.map((item) => item.result);
}

/** Use the same readable articles and the caller's link format for every source of results. */
export function searchHelp(
	rawQuery: string,
	articles = getHelpArticles(),
	hrefFor = helpHref
): HelpSearchResult[] {
	const query = helpQuery(rawQuery);
	const exact = searchHelpText(query, articles, hrefFor);
	const match = matchGuides(query, articles);
	if (match.kind === 'outOfScope' || !match.query.length) return exact;

	const question = /[?!.]$|^(?:wie|wo|was|warum|wieso|wann|kann|könnte|ich|welche\w*)\b/iu.test(
		query
	);
	const results = new Map<string, HelpSearchResult>();
	function add(hit: HelpSearchResult) {
		if (!results.has(hit.article.id)) results.set(hit.article.id, hit);
	}
	// Keep literal ranking and section anchors for keywords. Questions should
	// lead straight to the relevant action, even when filler words occur in prose.
	if (!question) exact.forEach(add);
	const cards =
		match.kind === 'guide'
			? [match.card]
			: match.ranked
					.filter((row) => row.overlap > match.query.length / 2)
					.slice(0, 3)
					.map((row) => row.card);
	for (const card of cards) {
		for (const [id, sectionId] of card.references) {
			if (results.has(id)) continue;
			const article = articles.find((item) => item.id === id);
			const section = article?.sections.find((item) => item.id === sectionId);
			if (article && section) add(resultFor(article, hrefFor, section));
		}
	}
	if (question || !exact.length) {
		const terms = match.query.join(' ');
		if (terms !== normalize(query))
			searchHelpText(terms, articles, hrefFor, results.size > 0).forEach(add);
	}
	if (question) exact.forEach(add);
	// A recognised synonym may occur only on the task card, not in the article text.
	if (results.size === 1 && match.kind === 'guide') {
		const guide = articles.find((item) => item.id === match.card.references[0][0]);
		const topic = articles.find((item) => item.id === guide?.topic);
		if (topic) add(resultFor(topic, hrefFor));
	}
	return [...results.values()];
}

export function helpIndexData(rawQuery: string | null, user: HelpViewer, hrefFor = helpHref) {
	const query = helpQuery(rawQuery);
	return {
		query,
		results: query ? searchHelp(query, getHelpArticles(user), hrefFor) : [],
		topics: getHelpTopics(user).map(({ id, path, title, description, icon, audience }) => ({
			id,
			path,
			title,
			description,
			icon,
			audience
		}))
	};
}
