<script lang="ts">
	import {
		highlightSegment,
		initHighlightCursor,
		taggedWordSegments,
		type DisplayChunk,
		type HighlightRange,
		type VerseSegment
	} from '$lib/bible/segments';
	import Footnote from './Footnote.svelte';
	import { placeVerseNotes } from '$lib/bible/verse-notes';
	import {
		isStrongAssignmentNote,
		strongAssignmentNotes,
		strongAssignmentMessage,
		wordHasStrong
	} from '$lib/bible/strong-assignment';

	/**
	 * Renders a verse from its stored segments.
	 *
	 * Structure comes from the database, so there is no HTML parsing, no `{@html}` and no way for
	 * imported text to inject markup — the reason verse content is stored as segments rather than as
	 * the HTML soup the previous version rebuilt on every request.
	 */
	let {
		segments,
		onStrongClick,
		activeStrong = null,
		showStrongAssignmentNotes = false,
		highlights = [],
		wordOffset = 0,
		wordPositionOffset = 0,
		selectable = false,
		completeVerse = true
	}: {
		segments: VerseSegment[];
		/** Called when a tagged word is activated; the reader opens its linked lexicon tab. */
		onStrongClick?: (strong: string, word: string, wordPosition: number) => void;
		/** Highlights a selected Strong's number, e.g. inside a result or occurrence list. */
		activeStrong?: string | null;
		/** Keep assignment uncertainty accessible in word-study occurrences, outside the reading text. */
		showStrongAssignmentNotes?: boolean;
		/** Translation-specific highlighted word ranges to paint within `segments`, if any. */
		highlights?: HighlightRange[];
		/** Global word index of `segments[0]`, so a verse split into a lead and a remainder (see
		 *  `splitVerseLead`) keeps `highlights` ranges aligned across both calls. */
		wordOffset?: number;
		/** Tagged-word offset, distinct from visible-word highlighting; matches verse_words.position. */
		wordPositionOffset?: number;
		/** False for slices already normalized together before splitting the verse lead. */
		completeVerse?: boolean;
		selectable?: boolean;
	} = $props();

	function matchesStrong(segment: Extract<VerseSegment, { kind: 'w' }>, strong: string | null) {
		return (
			strong !== null && (segment.strong === strong || (segment.strongs?.includes(strong) ?? false))
		);
	}

	type RenderPart = { segment: VerseSegment; suffix: string };
	const assignmentWords = $derived(
		new Map(strongAssignmentNotes(segments).map(({ note, word }) => [note, word]))
	);
	const wordPositions = $derived(
		new Map(taggedWordSegments(segments).map((word, index) => [word, index + wordPositionOffset]))
	);

	function isHiddenAssignmentNote(segment: VerseSegment): boolean {
		if (!isStrongAssignmentNote(segment)) return false;
		if (!showStrongAssignmentNotes) return true;
		const word = assignmentWords.get(segment);
		return !!activeStrong && (!word || !wordHasStrong(word, activeStrong));
	}

	function keepClosingPunctuation(list: VerseSegment[]): RenderPart[] {
		const parts: RenderPart[] = [];
		for (const original of list) {
			if (isHiddenAssignmentNote(original)) continue;
			let segment = original;
			const previous = parts.at(-1);
			if (
				typeof segment === 'string' &&
				previous &&
				typeof previous.segment !== 'string' &&
				previous.segment.kind !== 'br'
			) {
				const punctuation = /^[,.;:!?…)\]}»”’]+/.exec(segment);
				if (punctuation) {
					previous.suffix += punctuation[0];
					segment = segment.slice(punctuation[0].length);
				}
			}
			if (segment !== '') parts.push({ segment, suffix: '' });
		}
		return parts;
	}

	const renderParts = $derived(
		keepClosingPunctuation(completeVerse ? placeVerseNotes(segments) : segments)
	);

	/**
	 * Per part: its own chunks, plus the (rare) glued-punctuation suffix's own chunks. Threaded
	 * through one shared cursor, in the same order the parts render, so word indices line up exactly
	 * as they would if `highlights` were applied to the original, unsplit `segments`.
	 */
	const displayParts = $derived.by(() => {
		const cursor = initHighlightCursor(wordOffset);
		return renderParts.map((part) => ({
			main: highlightSegment(part.segment, highlights, cursor),
			suffix: part.suffix ? highlightSegment(part.suffix, highlights, cursor) : []
		}));
	});
</script>

{#snippet chunk(item: DisplayChunk)}
	{#if item.kind === 'text'}
		{#if item.color || (selectable && item.word !== null)}<span
				data-reader-word={selectable ? item.word : null}
				class:partial-highlight={item.color}
				data-verse-marker-run={item.color}
				style:--saved-marker-color={item.color}>{item.text}</span
			>{:else}{item.text}{/if}
	{:else if item.kind === 'br'}
		<br />
	{:else if item.kind === 'w'}
		<button
			type="button"
			class="strong"
			class:active={matchesStrong(item.segment, activeStrong)}
			class:has-highlight={item.color}
			data-reader-word={selectable ? item.word : null}
			data-strong={item.segment.strong}
			data-strongs={item.segment.strongs?.join(' ')}
			title={item.segment.morph ?? undefined}
			data-verse-marker-run={item.color}
			style:--saved-marker-color={item.color}
			onclick={() =>
				onStrongClick?.(item.segment.strong, item.segment.text, wordPositions.get(item.segment)!)}
			>{item.segment.text}</button
		>
	{:else if item.kind === 'em'}
		<em
			class:has-highlight={item.color}
			data-reader-word={selectable ? item.word : null}
			data-verse-marker-run={item.color}
			style:--saved-marker-color={item.color}>{item.text}</em
		>
	{:else if item.kind === 'note'}
		{#if !isHiddenAssignmentNote(item.segment)}
			{@const assignmentWord = assignmentWords.get(item.segment)}
			&#8288;<Footnote
				marker={item.segment.marker}
				highlightColor={item.color}
				text={assignmentWord
					? strongAssignmentMessage(assignmentWord, activeStrong)
					: item.segment.text}
			/>
		{/if}
	{:else if item.kind === 'wj'}
		<span class="words-of-jesus"
			>{#each item.children as child, index (index)}{@render chunk(child)}{/each}</span
		>
	{:else if item.kind === 'nd'}
		<span class="divine-name"
			>{#each item.children as child, index (index)}{@render chunk(child)}{/each}</span
		>
	{/if}
{/snippet}

{#each renderParts as part, index (index)}
	{@const segment = part.segment}
	{@const display = displayParts[index]!}
	{#if typeof segment === 'string'}
		{#each display.main as item, itemIndex (itemIndex)}{@render chunk(item)}{/each}
	{:else if segment.kind === 'br'}
		<br />
	{:else}
		<span class:keep-punctuation={segment.kind === 'w' || segment.kind === 'em'}
			>{#each display.main as item, itemIndex (itemIndex)}{@render chunk(
					item
				)}{/each}{#each display.suffix as item, itemIndex (itemIndex)}{@render chunk(
					item
				)}{/each}</span
		>
	{/if}
{/each}

<style>
	.keep-punctuation {
		white-space: nowrap;
	}

	/* Touch readers can discover tagged words without hovering. */
	.strong {
		display: inline;
		padding: 0;
		border: 0;
		border-radius: 0.2rem;
		background: none;
		font: inherit;
		color: inherit;
		text-align: inherit;
		cursor: pointer;
		text-decoration-line: underline;
		text-decoration-style: dotted;
		text-decoration-thickness: 1px;
		text-decoration-color: color-mix(in oklab, currentColor 28%, transparent);
		text-underline-offset: 0.2em;
	}

	@media (any-hover: hover) {
		:global(.flow-verse) .strong {
			text-decoration-line: none;
		}

		:global(.flow-verse:hover) .strong,
		:global(.flow-verse:has(:focus-visible)) .strong {
			text-decoration-line: underline;
		}
	}

	.strong:hover,
	.strong:focus-visible {
		text-decoration-style: solid;
		text-decoration-color: var(--color-accent-500);
	}

	.strong.active,
	.strong:global(.strong-hover) {
		--strong-background: color-mix(in oklab, var(--color-accent-500) 22%, transparent);
		background-color: var(--strong-background);
		border-radius: 0.2rem;
	}

	.words-of-jesus {
		color: oklch(0.5 0.17 25);
	}

	:global(.dark) .words-of-jesus {
		color: oklch(0.72 0.15 25);
	}

	.divine-name {
		font-variant-caps: small-caps;
	}

	/* The static fallback uses pastel backgrounds while the chapter paint layer is unavailable. */
	.partial-highlight,
	.strong.has-highlight,
	em.has-highlight {
		background-color: var(--saved-marker-color);
		border-radius: 0;
		color: oklch(0.28 0.02 90);
	}

	:global(.verse-markers-ready) .partial-highlight,
	:global(.verse-markers-ready) .strong.has-highlight,
	:global(.verse-markers-ready) em.has-highlight {
		background-color: var(--strong-background, transparent);
		color: inherit;
	}
</style>
