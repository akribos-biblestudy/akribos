import type { Action } from 'svelte/action';
import '$lib/typography/verse-markers.css';

type Line = { left: number; top: number; right: number; bottom: number };

function mergeLineFragments(fragments: readonly Line[]): Line[] {
	const rows: Line[][] = [];
	const center = (rect: Line) => (rect.top + rect.bottom) / 2;
	// Group vertically before sorting left to right. A superscript can sit above the rest of
	// its row, but still needs to join the surrounding text at its horizontal position.
	for (const rect of [...fragments].sort((a, b) => center(a) - center(b))) {
		const row = rows.at(-1);
		const first = row?.[0];
		if (
			row &&
			first &&
			center(rect) - center(first) <
				Math.max(first.bottom - first.top, rect.bottom - rect.top) * 0.45
		) {
			row.push(rect);
		} else {
			rows.push([rect]);
		}
	}
	return rows.flatMap((row) => {
		const runs: Line[] = [];
		for (const rect of row.sort((a, b) => a.left - b.left)) {
			const previous = runs.at(-1);
			if (previous && rect.left <= previous.right + 0.75) {
				previous.right = Math.max(previous.right, rect.right);
				previous.top = Math.min(previous.top, rect.top);
				previous.bottom = Math.max(previous.bottom, rect.bottom);
			} else {
				runs.push({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
			}
		}
		return runs;
	});
}

function visibleRects(range: Range): DOMRect[] {
	return [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
}

function textRects(root: HTMLElement, range: Range): DOMRect[] {
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
		acceptNode: (text) =>
			text.parentElement?.closest('.footnote-popup')
				? NodeFilter.FILTER_REJECT
				: NodeFilter.FILTER_ACCEPT
	});
	const fragments: DOMRect[] = [];
	for (let text = walker.nextNode(); text; text = walker.nextNode()) {
		range.selectNodeContents(text);
		fragments.push(...visibleRects(range));
	}
	return fragments;
}

function fillColors(hex: string): { light: string; dark: string } {
	const digits = hex.slice(1);
	const full = digits.length === 3 ? digits.replace(/./g, (digit) => digit + digit) : digits;
	if (!/^#[a-f\d]{3}(?:[a-f\d]{3})?$/i.test(hex)) return { light: hex, dark: hex };
	const value = Number.parseInt(full, 16);
	const r = ((value >> 16) & 255) / 255;
	const g = ((value >> 8) & 255) / 255;
	const b = (value & 255) / 255;
	const high = Math.max(r, g, b);
	const low = Math.min(r, g, b);
	const delta = high - low;
	const lightness = (high + low) / 2;
	const saturation = delta ? delta / (1 - Math.abs(2 * lightness - 1)) : 0;
	let hue = 0;
	if (delta) {
		hue = high === r ? (g - b) / delta : high === g ? 2 + (b - r) / delta : 4 + (r - g) / delta;
	}
	const hsl = `${((hue + 6) % 6) * 60},${saturation * 100}%`;
	return {
		light: `hsla(${hsl},${Math.max(70, Math.min(79, lightness * 100))}%,0.69)`,
		dark: `hsla(${hsl},${Math.max(35, Math.min(64, lightness * 100))}%,0.39)`
	};
}

/** A broad, nearly level stroke with slight variation at the ends. */
function markerPath(width: number, height: number, seed: number): string {
	const middle = width * (0.53 + (seed % 3) * 0.025);
	const before = middle * 0.46;
	const after = middle + (width - middle) * 0.53;
	const bend = Math.max(0.1, Math.min(0.6, width * 0.007)) * (seed % 2 ? 1 : -1);
	const tilt = ((seed % 5) - 2) * 0.08;
	const half = height * 0.43;
	const startHalf = half * (0.87 + (seed % 4) * 0.025);
	const endHalf = half * (0.84 + (seed % 3) * 0.04);
	const y = height / 2;
	const left = y + tilt;
	const right = y - tilt;
	const center = y - bend * 0.32;
	const firstBend = left + bend;
	const secondBend = right - bend * 0.85;
	return `path("M 0,${left - startHalf}
		C ${before},${firstBend - half} ${before},${firstBend - half} ${middle},${center - half}
		C ${after},${secondBend - half} ${after},${secondBend - half} ${width},${right - endHalf}
		L ${width},${right + endHalf}
		C ${after},${secondBend + half} ${after},${secondBend + half} ${middle},${center + half}
		C ${before},${firstBend + half} ${before},${firstBend + half} 0,${left + startHalf} Z")`.replace(
		/\s+/g,
		' '
	);
}

/**
 * Paint only after browser layout, without inserting elements between words. Each chapter
 * gets one decoration layer, so lead words, emphasis and Strong's buttons join the same stroke.
 */
export const paintVerseMarkers: Action<HTMLElement> = (node) => {
	if (!window.ResizeObserver) return;

	const layer = document.createElement('span');
	layer.dataset.verseMarkerLayer = '';
	layer.setAttribute('aria-hidden', 'true');
	const strokes = document.createElement('span');
	layer.append(strokes);
	node.prepend(layer);
	let currentRail: HTMLElement | undefined;
	const range = document.createRange();
	let frame = 0;

	function paint() {
		frame = 0;
		const origin = node.getBoundingClientRect();
		const bands = document.createDocumentFragment();
		const partials = new Map<Element, Map<string, Line[]>>();
		const colors = new Map<string, ReturnType<typeof fillColors>>();
		let seed = 0;

		function append(color: string, rects: Line[], verse: Element, kind: 'verse' | 'partial') {
			const fills = colors.get(color) ?? fillColors(color);
			colors.set(color, fills);
			for (const rect of mergeLineFragments(rects)) {
				const band = document.createElement('span');
				const width = rect.right - rect.left;
				const height = rect.bottom - rect.top;
				band.dataset.markerKind = kind;
				band.dataset.markerVerse = verse.getAttribute('data-verse-key') ?? '';
				band.style.left = `${rect.left - origin.left}px`;
				band.style.top = `${rect.top - origin.top}px`;
				band.style.width = `${width}px`;
				band.style.height = `${height}px`;
				band.style.setProperty('--marker-light', fills.light);
				band.style.setProperty('--marker-dark', fills.dark);
				band.style.clipPath = markerPath(width, height, seed++);
				bands.append(band);
			}
		}

		for (const verse of node.querySelectorAll<HTMLElement>('[data-verse-marker]')) {
			const texts = [...verse.querySelectorAll<HTMLElement>('.verse-text')];
			const rects = (texts.length ? texts : [verse]).flatMap((text) => textRects(text, range));
			append(verse.dataset.verseMarker!, rects, verse, 'verse');
		}
		let previousRun: HTMLElement | undefined;
		for (const run of node.querySelectorAll<HTMLElement>('[data-verse-marker-run]')) {
			const verse = run.closest('[data-verse-key], [data-reference]') ?? node;
			const byColor = partials.get(verse) ?? new Map<string, Line[]>();
			const color = run.dataset.verseMarkerRun!;
			const rects = byColor.get(color) ?? [];
			if (
				run.classList.contains('footnote-marker') &&
				previousRun?.dataset.verseMarkerRun === color &&
				verse.contains(previousRun)
			) {
				// Imported spaces before a footnote still connect it to its marked word.
				range.setStartAfter(previousRun);
				range.setEndBefore(run);
				if (/^[\s\u2060]+$/u.test(range.toString())) rects.push(...visibleRects(range));
			}
			rects.push(...textRects(run, range));
			byColor.set(color, rects);
			partials.set(verse, byColor);
			previousRun = run;
		}
		for (const [verse, byColor] of partials) {
			for (const [color, rects] of byColor) append(color, rects, verse, 'partial');
		}
		strokes.replaceChildren(bands);

		const verse = node.querySelector<HTMLElement>('[data-verse-key][aria-current="location"]');
		if (currentRail && currentRail.dataset.currentVerseRail !== verse?.dataset.verseKey) {
			currentRail.remove();
			currentRail = undefined;
		}
		if (verse) {
			const lines = [...verse.querySelectorAll('.verse-text')].flatMap((text) =>
				[...text.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0)
			);
			if (lines.length) {
				// Resizing, a late font or painting a saved highlight must keep the original fade time.
				if (!currentRail) {
					currentRail = document.createElement('span');
					currentRail.dataset.currentVerseRail = verse.dataset.verseKey!;
					layer.append(currentRail);
				}
				const top = Math.min(...lines.map((rect) => rect.top));
				const bottom = Math.max(...lines.map((rect) => rect.bottom));
				currentRail.style.top = `${top - origin.top - 1}px`;
				currentRail.style.height = `${bottom - top}px`;
			}
		}
		node.classList.toggle('verse-markers-ready', strokes.hasChildNodes() || !!currentRail);
	}

	function schedule() {
		if (!frame) frame = requestAnimationFrame(paint);
	}

	const resize = new ResizeObserver(schedule);
	// Prepending a chapter increases this chapter's top padding without resizing its content.
	resize.observe(node, { box: 'border-box' });
	const changes = new MutationObserver((records) => {
		if (records.some(({ target }) => !layer.contains(target))) schedule();
	});
	changes.observe(node, {
		subtree: true,
		childList: true,
		characterData: true,
		attributeFilter: ['aria-current', 'data-verse-marker', 'data-verse-marker-run']
	});
	document.fonts?.addEventListener('loadingdone', schedule);
	schedule();

	return {
		destroy() {
			changes.disconnect();
			resize.disconnect();
			document.fonts?.removeEventListener('loadingdone', schedule);
			cancelAnimationFrame(frame);
			layer.remove();
			node.classList.remove('verse-markers-ready');
		}
	};
};
