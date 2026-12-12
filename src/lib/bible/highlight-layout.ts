import { countVerseWords, type VerseSegment } from './segments.ts';
import { spanRangeForVerse } from './highlight-span.ts';

export type ChapterHighlight = {
	verse: number;
	endVerse: number;
	styleId: string;
	color: string;
	name: string | null;
	/** Whole verses are shared. Local word indices are inclusive and start at zero. */
	resourceId: string | null;
	startWord: number | null;
	endWord: number | null;
};

type Paint = Pick<ChapterHighlight, 'styleId' | 'color' | 'name'>;
export type HighlightEdit = Pick<
	ChapterHighlight,
	'verse' | 'endVerse' | 'startWord' | 'endWord'
> & {
	paint: Paint | null;
};

export function chapterWordCounts(
	rows: readonly { verse: number; cells: ({ segments: VerseSegment[] } | null)[] }[]
) {
	return new Map(
		rows.map(({ verse, cells }) => [verse, cells[0] ? countVerseWords(cells[0].segments) : 0])
	);
}

/**
 * Project one translation in reading order. Stored marks come oldest first so that even a legacy
 * overlap has exactly one winner. A whole verse stays shared until a word actually changes colour.
 * Only edited verses need word slots. Folding them back into runs also joins touching excerpts.
 */
export function resolveHighlights(
	marks: readonly ChapterHighlight[],
	resourceId: string,
	counts: ReadonlyMap<number, number>,
	edit?: HighlightEdit
): ChapterHighlight[] {
	const whole = new Map<number, Paint>();
	const local = new Map<number, (Paint | null)[]>();

	function apply({ verse, endVerse, startWord, endWord, paint }: HighlightEdit) {
		if (startWord === null || endWord === null) {
			for (let v = verse; v <= endVerse; v++) {
				if (paint) {
					whole.set(v, paint);
					local.delete(v);
				} else {
					// Clearing a shared mark leaves separately edited translations alone.
					whole.delete(v);
				}
			}
			return;
		}

		const span = { from: { verse, word: startWord }, to: { verse: endVerse, word: endWord } };
		for (const [v, count] of counts) {
			const range = spanRangeForVerse(span, v, count);
			if (!range) continue;
			const shared = whole.get(v);
			if (shared && shared.styleId === paint?.styleId) continue;
			const words = local.get(v) ?? Array<Paint | null>(count).fill(shared ?? null);
			words.fill(paint, range.start, range.end + 1);
			local.set(v, words);
			whole.delete(v);
		}
	}

	for (const mark of marks) {
		if (mark.resourceId !== null && mark.resourceId !== resourceId) continue;
		const { styleId, name, color } = mark;
		apply({ ...mark, paint: { styleId, name, color } });
	}
	if (edit) apply(edit);

	// Printed verses can span several numbers. The next actual text row is the next
	// word boundary even when the intervening verse number has no row of its own.
	const previousVerse = new Map<number, number>();
	let previous: number | undefined;
	for (const v of [...counts.keys()].sort((a, b) => a - b)) {
		if (!counts.get(v)) continue;
		if (previous !== undefined) previousVerse.set(v, previous);
		previous = v;
	}
	const result: ChapterHighlight[] = [];
	for (const verse of [...whole.keys(), ...local.keys()].sort((a, b) => a - b)) {
		const shared = whole.get(verse);
		if (shared) {
			result.push({
				...shared,
				verse,
				endVerse: verse,
				resourceId: null,
				startWord: null,
				endWord: null
			});
			continue;
		}
		const words = local.get(verse)!;
		for (let start = 0; start < words.length;) {
			const paint = words[start];
			let end = start;
			while (end + 1 < words.length && words[end + 1]?.styleId === paint?.styleId) end++;
			if (paint) {
				const prev = result.at(-1);
				if (
					start === 0 &&
					prev?.resourceId === resourceId &&
					prev.styleId === paint.styleId &&
					previousVerse.get(verse) === prev.endVerse &&
					prev.endWord === (counts.get(prev.endVerse) ?? 0) - 1
				) {
					prev.endVerse = verse;
					prev.endWord = end;
				} else {
					result.push({
						...paint,
						verse,
						endVerse: verse,
						resourceId,
						startWord: start,
						endWord: end
					});
				}
			}
			start = end + 1;
		}
	}
	return result;
}
