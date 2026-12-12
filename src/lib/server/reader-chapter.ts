import { bookName, bookShortName } from '$lib/bible/book-names';
import { bookTitle } from '$lib/bible/book-titles';
import { chapterWordCounts, resolveHighlights } from '$lib/bible/highlight-layout';
import { nextChapter, previousChapter } from '$lib/bible/reference';
import type { Database } from './db/client.ts';
import { loadChapter } from './repositories/chapter.ts';
import { loadReferenceResources } from './repositories/reference-resources.ts';
import type { ReadableResource } from './repositories/resources.ts';
import { loadChapterHighlights } from './repositories/verse-highlights.ts';
import { markedVersesByList } from './repositories/verse-lists.ts';
import { loadReaderDocumentAnchors } from './repositories/reader-documents.ts';

/**
 * Loads one chapter for one resource tab. Reader tabs can sit at unrelated references, so their
 * streams must not share the old page-wide chapter grid. Keeping the payload builder here also makes
 * the SSR chapter and endless-scroll API byte-for-byte compatible.
 */
export async function loadReaderTabChapter(
	db: Database,
	resource: ReadableResource,
	reference: { book: number; chapter: number },
	userId: string | null
) {
	const bibleIds = resource.kind === 'bible' ? [resource.id] : [];
	const referenceIds =
		resource.kind === 'commentary' || resource.kind === 'xrefs' ? [resource.id] : [];
	const [chapter, referenceResources, highlights, markedVerses, documentAnchors] =
		await Promise.all([
			loadChapter(db, {
				resourceIds: bibleIds,
				book: reference.book,
				chapter: reference.chapter
			}),
			loadReferenceResources(db, {
				resourceIds: referenceIds,
				book: reference.book,
				chapter: reference.chapter
			}),
			userId && resource.kind === 'bible'
				? loadChapterHighlights(db, userId, reference.book, reference.chapter, resource.id)
				: Promise.resolve([]),
			userId
				? markedVersesByList(db, userId, reference.book, reference.chapter)
				: Promise.resolve([]),
			loadReaderDocumentAnchors(
				db,
				userId,
				resource.kind === 'bible' ? resource.id : null,
				reference
			)
		]);

	for (const verse of referenceResources.verseNumbers) {
		if (!chapter.rows.some((row) => row.verse === verse)) {
			chapter.rows.push({ verse, cells: bibleIds.map(() => null) });
		}
	}
	chapter.rows.sort((left, right) => left.verse - right.verse);
	chapter.empty = chapter.rows.length === 0;

	return {
		resourceId: resource.id,
		reference,
		fullTitle: `${bookName(reference.book)} ${reference.chapter}`,
		shortBookName: bookShortName(reference.book),
		bookTitle: bookTitle(reference.book, resource.language),
		chapter: { ...chapter, headings: [...chapter.headings.entries()] },
		highlights: highlights.length
			? resolveHighlights(highlights, resource.id, chapterWordCounts(chapter.rows))
			: [],
		markedVerses,
		documentAnchors,
		referenceResources,
		navigation: {
			previous: previousChapter(reference.book, reference.chapter),
			next: nextChapter(reference.book, reference.chapter)
		}
	};
}
