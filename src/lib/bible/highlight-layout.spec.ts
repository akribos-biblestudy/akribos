import { describe, expect, it } from 'vitest';
import { resolveHighlights, type ChapterHighlight } from './highlight-layout.ts';

const red = { styleId: 'red', name: null, color: '#ff0000' };
const yellow = { styleId: 'yellow', name: null, color: '#ffff00' };
const counts = new Map([
	[16, 8],
	[17, 7]
]);
const whole: ChapterHighlight = {
	verse: 16,
	endVerse: 16,
	resourceId: null,
	startWord: null,
	endWord: null,
	...red
};
function words(startWord: number, endWord: number, paint = red, verse = 16, endVerse = verse) {
	return { verse, endVerse, resourceId: 'A', startWord, endWord, ...paint };
}

describe('effective word highlights', () => {
	it('resolves an older excerpt, a shared verse and a newer excerpt in write order', () => {
		const history = [words(2, 4, yellow, 16, 17), whole, words(3, 5, yellow)];
		const expected = [words(0, 2), words(3, 5, yellow), words(6, 7), words(0, 4, yellow, 17)];
		expect(resolveHighlights(history, 'A', counts)).toEqual(expected);
		expect(resolveHighlights(expected, 'A', counts)).toEqual(expected);
		expect(resolveHighlights(history, 'B', counts)).toEqual([whole]);
	});
	it('keeps the shared verse when a local pick would only duplicate the colour', () => {
		expect(resolveHighlights([whole, words(1, 3)], 'A', counts)).toEqual([whole]);
	});
	it('merges both sides again after recolouring a gap even across a verse boundary', () => {
		const wide = words(2, 3, red, 16, 17);
		const middle = words(5, 1, yellow, 16, 17);
		const split = resolveHighlights([wide, middle], 'A', counts);
		expect(split).toEqual([words(2, 4), middle, words(2, 3, red, 17)]);
		expect(resolveHighlights(split, 'A', counts, { ...middle, paint: red })).toEqual([wide]);
		expect(resolveHighlights(split, 'A', counts, { ...middle, paint: null })).toEqual([
			words(2, 4),
			words(2, 3, red, 17)
		]);
	});
	it('preserves one selection across a printed 16–17 followed by verse 18', () => {
		const combined = words(4, 1, red, 16, 18);
		const printed = new Map([
			[16, 8],
			[17, 0],
			[18, 6]
		]);
		expect(resolveHighlights([combined], 'A', printed)).toEqual([combined]);
	});
});
