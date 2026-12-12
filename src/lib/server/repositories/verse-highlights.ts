/**
 * Verse highlights: which verse (or section of a verse) carries which colour from a reader's palette.
 *
 * Whole verses apply across translations. Editing part of one replaces the shared colour in
 * that translation with disjoint word ranges. Another translation keeps its own word boundaries.
 */

import { and, asc, eq, inArray, isNull, notExists, or, sql } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { countVerseWords, type VerseSegment } from '../../bible/segments.ts';
import {
	resolveHighlights,
	type ChapterHighlight,
	type HighlightEdit
} from '../../bible/highlight-layout.ts';
import {
	highlightStyles,
	resources,
	users,
	verseHighlightExclusions,
	verseHighlights,
	verses
} from '../db/schema.ts';
import { readableResourceCondition, type ResourceAccessChannel } from './resources.ts';

export type { ChapterHighlight } from '../../bible/highlight-layout.ts';

function visibleIn(db: Pick<Database, 'select'>, resourceId: string) {
	return notExists(
		db
			.select({ id: verseHighlightExclusions.highlightId })
			.from(verseHighlightExclusions)
			.where(
				and(
					eq(verseHighlightExclusions.highlightId, verseHighlights.id),
					eq(verseHighlightExclusions.resourceId, resourceId)
				)
			)
	);
}

/**
 * A translation-specific span, as selected in the reader: `start` is a word index in the section's
 * first verse (the one the reference names) and `end` one in `endVerse`. `endVerse` is left out for a
 * section that stays inside a single verse.
 */
export type WordRange = { resourceId: string; start: number; end: number; endVerse?: number };

/** The verse a section starts at, plus the verse it ends at for a whole-verse section. */
export type SectionReference = {
	book: number;
	chapter: number;
	verse: number;
	/** Last verse a whole-verse section covers; defaults to `verse`. */
	verseEnd?: number;
};

export type HighlightedVerse = {
	id: string;
	book: number;
	chapter: number;
	verse: number;
	endVerse: number;
	segments: VerseSegment[] | null;
	updatedAt: Date;
	/** Null for a whole-verse highlight; the translation a partial one belongs to otherwise. */
	resourceId: string | null;
	startWord: number | null;
	endWord: number | null;
};

/**
 * All verses carrying one palette colour, with text from the requested Bible where available.
 *
 * A partial highlight only ever means something in its own translation, so its text is loaded from
 * `resourceId` on the highlight itself rather than the requested one; a whole-verse highlight falls
 * back to `defaultResourceId` as before.
 */
export async function listHighlightedVerses(
	db: Database,
	userId: string,
	styleId: string,
	defaultResourceId: string | null,
	channel: ResourceAccessChannel = 'reader'
): Promise<{
	style: { id: string; color: string; name: string | null };
	verses: HighlightedVerse[];
} | null> {
	const [style] = await db
		.select({ id: highlightStyles.id, color: highlightStyles.color, name: highlightStyles.name })
		.from(highlightStyles)
		.where(and(eq(highlightStyles.id, styleId), eq(highlightStyles.userId, userId)))
		.limit(1);
	if (!style) return null;

	const highlighted = await db
		.select({
			id: verseHighlights.id,
			book: verseHighlights.bookId,
			chapter: verseHighlights.chapter,
			verse: verseHighlights.verse,
			endVerse: verseHighlights.endVerse,
			segments: verses.segments,
			updatedAt: verseHighlights.updatedAt,
			resourceId: verseHighlights.resourceId,
			startWord: verseHighlights.startWord,
			endWord: verseHighlights.endWord
		})
		.from(verseHighlights)
		.leftJoin(
			resources,
			and(
				eq(resources.id, sql`coalesce(${verseHighlights.resourceId}, ${defaultResourceId})`),
				eq(resources.kind, 'bible'),
				readableResourceCondition(userId, channel)
			)
		)
		.leftJoin(
			verses,
			and(
				// A partial highlight only exists relative to its own translation; a whole-verse one
				// falls back to whichever bible the caller asked for.
				eq(verses.resourceId, resources.id),
				eq(verses.bookId, verseHighlights.bookId),
				eq(verses.chapter, verseHighlights.chapter),
				eq(verses.verse, verseHighlights.verse)
			)
		)
		.where(
			and(
				eq(verseHighlights.userId, userId),
				eq(verseHighlights.styleId, styleId),
				defaultResourceId ? visibleIn(db, defaultResourceId) : undefined
			)
		)
		.orderBy(asc(verseHighlights.bookId), asc(verseHighlights.chapter), asc(verseHighlights.verse));

	return { style, verses: highlighted };
}

/**
 * Old clients allowed overlaps. Replay in write order with a deterministic tie break.
 * Exclusions belong to the shared row, so deleting its last local fragment won't expose it.
 */
export async function loadChapterHighlights(
	db: Pick<Database, 'select'>,
	userId: string,
	book: number,
	chapter: number,
	resourceId: string
) {
	return db
		.select({
			id: verseHighlights.id,
			verse: verseHighlights.verse,
			endVerse: verseHighlights.endVerse,
			styleId: verseHighlights.styleId,
			color: highlightStyles.color,
			name: highlightStyles.name,
			resourceId: verseHighlights.resourceId,
			startWord: verseHighlights.startWord,
			endWord: verseHighlights.endWord
		})
		.from(verseHighlights)
		.innerJoin(highlightStyles, eq(highlightStyles.id, verseHighlights.styleId))
		.where(
			and(
				inChapter(userId, book, chapter),
				or(isNull(verseHighlights.resourceId), eq(verseHighlights.resourceId, resourceId)),
				visibleIn(db, resourceId)
			)
		)
		.orderBy(
			asc(verseHighlights.updatedAt),
			asc(verseHighlights.createdAt),
			asc(sql`${verseHighlights.resourceId} is not null`),
			asc(verseHighlights.id)
		);
}

function inChapter(userId: string, book: number, chapter: number) {
	return and(
		eq(verseHighlights.userId, userId),
		eq(verseHighlights.bookId, book),
		eq(verseHighlights.chapter, chapter)
	);
}

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
type Stored = ChapterHighlight & { id: string };

async function loadWordCounts(
	db: Transaction,
	userId: string,
	{ book, chapter }: SectionReference,
	resourceId: string
) {
	const rows = await db
		.select({ verse: verses.verse, segments: verses.segments })
		.from(verses)
		.innerJoin(resources, eq(resources.id, verses.resourceId))
		.where(
			and(
				eq(verses.resourceId, resourceId),
				eq(verses.bookId, book),
				eq(verses.chapter, chapter),
				eq(resources.kind, 'bible'),
				readableResourceCondition(userId)
			)
		);
	return new Map(rows.map((row) => [row.verse, countVerseWords(row.segments)]));
}

/** Keep stable ids and dates on unaffected runs, including marks in the rest of the chapter. */
async function saveLocalRuns(
	tx: Transaction,
	userId: string,
	{ book, chapter }: SectionReference,
	resourceId: string,
	before: Stored[],
	after: ChapterHighlight[],
	edit: HighlightEdit
) {
	const shared = new Set(after.filter((h) => h.resourceId === null).map((h) => h.verse));
	const key = (h: ChapterHighlight) =>
		[h.verse, h.startWord, h.endVerse, h.endWord, h.styleId].join(':');
	const added = new Map(after.filter((h) => h.resourceId !== null).map((h) => [key(h), h]));
	const removed: string[] = [];
	const exclusions: { highlightId: string; resourceId: string }[] = [];
	for (const h of before) {
		if (h.resourceId !== null) {
			if (!added.delete(key(h))) removed.push(h.id);
		} else if (
			!shared.has(h.verse) &&
			(edit.startWord !== null || h.verse < edit.verse || h.verse > edit.endVerse)
		) {
			exclusions.push({ highlightId: h.id, resourceId });
		}
	}
	if (exclusions.length) await tx.insert(verseHighlightExclusions).values(exclusions);
	if (removed.length) await tx.delete(verseHighlights).where(inArray(verseHighlights.id, removed));
	if (added.size)
		await tx.insert(verseHighlights).values(
			[...added.values()].map((h) => ({
				userId,
				bookId: book,
				chapter,
				resourceId,
				verse: h.verse,
				endVerse: h.endVerse,
				startWord: h.startWord,
				endWord: h.endWord,
				styleId: h.styleId
			}))
		);
}

async function changeHighlight(
	db: Database,
	userId: string,
	reference: SectionReference,
	styleId: string | null,
	range?: WordRange | null
) {
	const { book, chapter, verse } = reference;
	await db.transaction(async (tx) => {
		// Serialize read/modify/write even when a chapter has no highlights to lock yet.
		const [owner] = await tx
			.select({ id: users.id })
			.from(users)
			.where(eq(users.id, userId))
			.for('update');
		if (!owner) return;
		const [paint] =
			styleId === null
				? []
				: await tx
						.select({
							styleId: highlightStyles.id,
							color: highlightStyles.color,
							name: highlightStyles.name
						})
						.from(highlightStyles)
						.where(and(eq(highlightStyles.id, styleId), eq(highlightStyles.userId, userId)));
		if (styleId !== null && !paint) return;

		const edit: HighlightEdit = {
			verse,
			endVerse: Math.max(verse, reference.verseEnd ?? verse),
			startWord: null,
			endWord: null,
			paint: paint ?? null
		};

		if (range) {
			const { resourceId } = range;
			const endVerse = Math.max(verse, range.endVerse ?? verse);
			const counts = await loadWordCounts(tx, userId, reference, resourceId);
			const first = counts.get(verse);
			const last = counts.get(endVerse);
			if (!first || !last) return;
			const startWord = Math.min(Math.max(0, range.start), first - 1);
			const endWord = Math.min(Math.max(verse === endVerse ? startWord : 0, range.end), last - 1);
			const before = await loadChapterHighlights(tx, userId, book, chapter, resourceId);
			// A full, newly drawn verse is shared. A local run that has grown to fill a
			// verse must still be editable and removable in its original translation.
			const full = verse === endVerse && startWord === 0 && endWord === first - 1;
			const existing =
				full &&
				resolveHighlights(before, resourceId, counts).some(
					(h) =>
						h.resourceId === resourceId &&
						h.verse === verse &&
						h.endVerse === verse &&
						h.startWord === startWord &&
						h.endWord === endWord
				);
			if (!full || existing || !paint) {
				const localEdit = { ...edit, startWord, endWord, endVerse };
				const after = resolveHighlights(before, resourceId, counts, localEdit);
				await saveLocalRuns(tx, userId, reference, resourceId, before, after, localEdit);
				return;
			}
		}

		// Split any local spans crossing the shared edit at their own translation's boundaries.
		const affected = await tx
			.selectDistinct({ resourceId: verseHighlights.resourceId })
			.from(verseHighlights)
			.where(
				and(
					inChapter(userId, book, chapter),
					sql`${verseHighlights.resourceId} is not null and ${verseHighlights.verse} <= ${edit.endVerse}
					and ${verseHighlights.endVerse} >= ${verse}`
				)
			);
		for (const { resourceId } of affected) {
			if (!resourceId) continue;
			const counts = await loadWordCounts(tx, userId, reference, resourceId);
			if (!counts.size) continue;
			const before = await loadChapterHighlights(tx, userId, book, chapter, resourceId);
			const after = resolveHighlights(before, resourceId, counts, edit);
			await saveLocalRuns(tx, userId, reference, resourceId, before, after, edit);
		}

		const numbers = Array.from({ length: edit.endVerse - verse + 1 }, (_, i) => verse + i);
		if (!paint) {
			await tx
				.delete(verseHighlights)
				.where(
					and(
						inChapter(userId, book, chapter),
						isNull(verseHighlights.resourceId),
						inArray(verseHighlights.verse, numbers)
					)
				);
			return;
		}

		const shared = await tx
			.insert(verseHighlights)
			.values(
				numbers.map((v) => ({
					userId,
					bookId: book,
					chapter,
					verse: v,
					endVerse: v,
					styleId: paint.styleId
				}))
			)
			.onConflictDoUpdate({
				target: [
					verseHighlights.userId,
					verseHighlights.bookId,
					verseHighlights.chapter,
					verseHighlights.verse
				],
				targetWhere: sql`${verseHighlights.resourceId} is null`,
				set: { styleId: paint.styleId, updatedAt: sql`clock_timestamp()` }
			})
			.returning({ id: verseHighlights.id });
		await tx.delete(verseHighlightExclusions).where(
			inArray(
				verseHighlightExclusions.highlightId,
				shared.map((h) => h.id)
			)
		);
	});
}

export function setVerseHighlight(
	db: Database,
	userId: string,
	reference: SectionReference,
	styleId: string,
	range?: WordRange | null
) {
	return changeHighlight(db, userId, reference, styleId, range);
}

export function removeVerseHighlight(
	db: Database,
	userId: string,
	reference: SectionReference,
	range?: WordRange | null
) {
	return changeHighlight(db, userId, reference, null, range);
}
