import { randomUUID } from 'node:crypto';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, getDb } from '../db/index.ts';
import {
	highlightStyles,
	resources,
	users,
	verseHighlightExclusions,
	verseHighlights,
	verses
} from '../db/schema.ts';
import {
	listHighlightedVerses,
	removeVerseHighlight,
	setVerseHighlight
} from './verse-highlights.ts';

describe('one highlight colour per word', () => {
	const db = getDb();
	const userId = randomUUID();
	const red = randomUUID();
	const yellow = randomUUID();
	const source = randomUUID();
	const other = randomUUID();
	const reference = { book: 43, chapter: 3, verse: 16 };
	const sourceText = 'Eins zwei drei vier fünf sechs sieben acht';
	const otherText = 'Ein anderer Text mit weniger Wörtern';

	beforeAll(async () => {
		await db.insert(users).values({ id: userId, email: `${userId}@example.com` });
		await db.insert(highlightStyles).values([
			{ id: red, userId, color: '#ff0000' },
			{ id: yellow, userId, color: '#ffff00' }
		]);
		await db.insert(resources).values(
			[source, other].map((id) => ({
				id,
				name: id,
				abbrev: id,
				kind: 'bible' as const,
				language: 'de',
				isPublic: true,
				status: 'ready' as const
			}))
		);
		await db.insert(verses).values(
			[source, other].flatMap((resourceId) => {
				const text = resourceId === source ? sourceText : otherText;
				return [16, 17, 18].map((verse) => ({
					resourceId,
					bookId: 43,
					chapter: 3,
					verse,
					text,
					segments: [text]
				}));
			})
		);
	});

	beforeEach(async () => {
		await db.delete(verseHighlights).where(eq(verseHighlights.userId, userId));
	});

	afterAll(async () => {
		await db.delete(users).where(eq(users.id, userId));
		await db.delete(resources).where(inArray(resources.id, [source, other]));
		await closeDb();
	});

	const words = (start: number, end: number) => ({ resourceId: source, start, end });
	const fragment = (styleId: string, startWord: number, endWord: number, verse = 16) => ({
		styleId,
		verse,
		endVerse: verse,
		resourceId: source,
		startWord,
		endWord
	});
	const whole = (styleId: string, verse = 16) => ({
		styleId,
		verse,
		endVerse: verse,
		resourceId: null,
		startWord: null,
		endWord: null
	});

	// Read the actual rows, so a hidden overlapping mark cannot pass through a display filter.
	function stored() {
		const h = verseHighlights;
		return db
			.select({
				styleId: h.styleId,
				verse: h.verse,
				endVerse: h.endVerse,
				resourceId: h.resourceId,
				startWord: h.startWord,
				endWord: h.endWord
			})
			.from(h)
			.where(eq(h.userId, userId))
			.orderBy(asc(h.verse), desc(h.resourceId), asc(h.startWord));
	}

	function excludedTranslations() {
		return db
			.select({
				resourceId: verseHighlightExclusions.resourceId,
				highlightResourceId: verseHighlights.resourceId
			})
			.from(verseHighlightExclusions)
			.innerJoin(verseHighlights, eq(verseHighlights.id, verseHighlightExclusions.highlightId))
			.where(eq(verseHighlights.userId, userId));
	}

	it('replaces an excerpt with the whole verse and keeps an erased middle clear only in its source', async () => {
		await setVerseHighlight(db, userId, reference, red, words(1, 5));
		expect(await stored()).toEqual([fragment(red, 1, 5)]);
		await setVerseHighlight(db, userId, reference, red);
		expect(await stored()).toEqual([whole(red)]);

		const middle = words(2, 4);
		const left = fragment(red, 0, 1);
		const right = fragment(red, 5, 7);
		await setVerseHighlight(db, userId, reference, yellow, middle);
		expect(await stored()).toEqual([whole(red), left, fragment(yellow, 2, 4), right]);
		expect(await excludedTranslations()).toEqual([
			{ resourceId: source, highlightResourceId: null }
		]);
		await removeVerseHighlight(db, userId, reference, middle);
		expect(await stored()).toEqual([whole(red), left, right]);
		expect(await excludedTranslations()).toEqual([
			{ resourceId: source, highlightResourceId: null }
		]);

		// Local fragments are always listed with their own text. Only the global
		// entry depends on the default translation used for the overview.
		const listed = async (defaultId: string) => {
			const result = await listHighlightedVerses(db, userId, red, defaultId);
			return result?.verses.sort((a, b) => (a.startWord ?? -1) - (b.startWord ?? -1));
		};
		const fragments = [
			{ resourceId: source, startWord: 0, endWord: 1, segments: [sourceText] },
			{ resourceId: source, startWord: 5, endWord: 7, segments: [sourceText] }
		];
		expect(await listed(source)).toMatchObject(fragments);
		expect(await listed(other)).toMatchObject([
			{ resourceId: null, startWord: null, endWord: null, segments: [otherText] },
			...fragments
		]);
		await setVerseHighlight(db, userId, reference, red);
		expect(await stored()).toEqual([whole(red)]);
		expect(await excludedTranslations()).toEqual([]);
	});

	it('merges overlapping and adjacent local ranges of the same colour', async () => {
		await setVerseHighlight(db, userId, reference, red, words(2, 4));
		await setVerseHighlight(db, userId, reference, red, words(4, 5));
		expect(await stored()).toEqual([fragment(red, 2, 5)]);
		await setVerseHighlight(db, userId, reference, red, words(1, 1));
		expect(await stored()).toEqual([fragment(red, 1, 5)]);
	});

	it('can recolour and erase a rejoined local verse without revealing its shared base', async () => {
		await setVerseHighlight(db, userId, reference, red);
		await setVerseHighlight(db, userId, reference, yellow, words(2, 4));
		await setVerseHighlight(db, userId, reference, red, words(2, 4));
		expect(await stored()).toEqual([whole(red), fragment(red, 0, 7)]);
		await setVerseHighlight(db, userId, reference, yellow, words(0, 7));
		expect(await stored()).toEqual([whole(red), fragment(yellow, 0, 7)]);
		await removeVerseHighlight(db, userId, reference, words(0, 7));
		expect(await stored()).toEqual([whole(red)]);
		expect((await listHighlightedVerses(db, userId, red, source))?.verses).toEqual([]);
		expect((await listHighlightedVerses(db, userId, red, other))?.verses).toHaveLength(1);
	});

	it('cuts a whole verse out of a longer local range without losing the two ends', async () => {
		await setVerseHighlight(db, userId, reference, red, { ...words(3, 2), endVerse: 18 });
		await setVerseHighlight(db, userId, { ...reference, verse: 17 }, yellow);
		expect(await stored()).toEqual([
			fragment(red, 3, 7, 16),
			whole(yellow, 17),
			fragment(red, 0, 2, 18)
		]);
	});

	it('serializes competing writes without duplicate colours or lost outer words', async () => {
		await Promise.all([
			setVerseHighlight(db, userId, reference, red, words(1, 4)),
			setVerseHighlight(db, userId, reference, yellow, words(3, 6))
		]);
		// Either writer can win the two contested words.
		expect([
			[fragment(red, 1, 2), fragment(yellow, 3, 6)],
			[fragment(red, 1, 4), fragment(yellow, 5, 6)]
		]).toContainEqual(await stored());
	});
});
