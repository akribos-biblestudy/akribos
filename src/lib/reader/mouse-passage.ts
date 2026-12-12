import type { WordPoint, HighlightSpan } from '$lib/bible/highlight-span';

export type Passage = {
	book: number;
	chapter: number;
	verse: number;
	endVerse: number;
	/** A printed verse can itself cover several verse numbers. */
	printedEnd: number;
	excerpt: boolean;
	limits: { resourceId: string; startWord: number; endWord: number };
	text: string;
	column: number;
};

type Grip = { x: number; y: number; height: number; visible: boolean };
export type Grips = { start: Grip; end: Grip };
type Extent = { scope: HTMLElement; span: HighlightSpan };
type Hit = {
	scope: HTMLElement;
	point: WordPoint;
	gap?: HighlightSpan;
	last: number;
	printedEnd: number;
};
type Callbacks = {
	saved: (chapterKey: string, resourceId: string, point: WordPoint) => HighlightSpan | undefined;
	paint: (grips: Grips | null) => void;
	show: (anchor: HTMLElement, passage: Passage, bounds: DOMRect, focus: boolean) => void;
	close: () => void;
	position: (bounds: DOMRect) => void;
};

const wordSelector = '[data-reader-word]';
const numberSelector = '.verse-number, .flow-chapter-number';
const verseOf = (row: HTMLElement) => Number(row.dataset.verseKey!.split(':')[2]);

function atWord(element: Element | null): Hit | null {
	const word = element?.closest<HTMLElement>(wordSelector);
	const row = word?.closest<HTMLElement>('.flow-verse');
	const scope = row?.closest<HTMLElement>('.flow-chapter.scripture');
	if (!scope || !word || !row) return null;
	const last = row.querySelectorAll<HTMLElement>(wordSelector);
	return {
		scope,
		point: { verse: verseOf(row), word: Number(word.dataset.readerWord) },
		last: Number(last[last.length - 1]!.dataset.readerWord),
		printedEnd: Number(row.dataset.verseEnd)
	};
}

function whole(hit: Hit): Extent {
	return {
		scope: hit.scope,
		span: {
			from: { verse: hit.point.verse, word: 0 },
			to: { verse: hit.point.verse, word: hit.last }
		}
	};
}

function sameSpan(a: HighlightSpan, b: HighlightSpan) {
	return (
		a.from.verse === b.from.verse &&
		a.from.word === b.from.word &&
		a.to.verse === b.to.verse &&
		a.to.word === b.to.word
	);
}

function ordered(a: WordPoint, b: WordPoint): HighlightSpan {
	return a.verse < b.verse || (a.verse === b.verse && a.word <= b.word)
		? { from: a, to: b }
		: { from: b, to: a };
}

// Spaces are text nodes between the indexed words. Keep both neighbours until
// the drag direction is known. A hold without dragging uses the nearer word.
function atPoint(target: Element | null, x: number, y: number): Hit | null {
	const direct = atWord(target);
	if (direct || !target || target.closest('a, button, [role="note"]')) return direct;
	const scope = target.closest('.flow-chapter.scripture');
	if (!scope) return null;
	let row = target.closest<HTMLElement>('.flow-verse');
	if (target === scope) {
		// In the leading above/below inline text the pointer hits the chapter.
		// Ask for the browser's line without creating a native selection.
		const node = document.caretPositionFromPoint?.(x, y)?.offsetNode;
		row = (node instanceof Element ? node : node?.parentElement)?.closest('.flow-verse') ?? null;
	}
	if (!row || !scope.contains(row)) return null;
	const halfLine = parseFloat(getComputedStyle(row).lineHeight) / 2;
	let left: HTMLElement | null = null;
	let right: HTMLElement | null = null;
	let leftEdge = -Infinity;
	let rightEdge = Infinity;
	for (const word of row.querySelectorAll<HTMLElement>(wordSelector)) {
		// A hyphenated word may have one rectangle on each of two lines.
		for (const rect of word.getClientRects()) {
			if (Math.abs(y - (rect.top + rect.height / 2)) > halfLine) continue;
			if (x >= rect.left && x <= rect.right) return atWord(word);
			if (rect.right < x && rect.right > leftEdge) {
				left = word;
				leftEdge = rect.right;
			}
			if (rect.left > x && rect.left < rightEdge) {
				right = word;
				rightEdge = rect.left;
			}
		}
	}
	// Never turn the chapter margins into a selection target.
	if (!left || !right) return target === scope ? null : atWord(left ?? right);
	const hit = atWord(x - leftEdge <= rightEdge - x ? left : right)!;
	const point = (word: HTMLElement) => ({
		verse: hit.point.verse,
		word: Number(word.dataset.readerWord)
	});
	hit.gap = ordered(point(left), point(right));
	return hit;
}

// Use the word on the inside of a gap, also for RTL, wrapped lines and grips.
function toward(hit: Hit, other: WordPoint) {
	const { gap } = hit;
	if (!gap) return hit.point;
	return other.verse < gap.to.verse || (other.verse === gap.to.verse && other.word < gap.to.word)
		? gap.from
		: gap.to;
}

// The DOM carries the same indices as the persisted ranges. Punctuation split off
// from a Strong button shares its index. Neither the verse label nor the notes count.
function measure({ scope, span: { from, to } }: Extent) {
	const column = scope.closest<HTMLElement>('.flow-column');
	if (!scope.isConnected || !column || column.ariaHidden === 'true') return null;
	const rows = Array.from(scope.querySelectorAll<HTMLElement>('.flow-verse')).filter(
		(row) => verseOf(row) >= from.verse && verseOf(row) <= to.verse
	);
	const head = rows[0],
		tail = rows.at(-1);
	if (!head || !tail || verseOf(head) !== from.verse || verseOf(tail) !== to.verse) return null;
	const ranges: Range[] = [];
	const pieces: HTMLElement[] = [];
	const lines: string[] = [];
	let full = from.word === 0;
	for (const row of rows) {
		const verse = verseOf(row);
		const runs = Array.from(row.querySelectorAll<HTMLElement>(wordSelector));
		if (!runs.length) continue;
		const last = Number(runs.at(-1)!.dataset.readerWord);
		const start = verse === from.verse ? from.word : 0;
		const end = verse === to.verse ? to.word : last;
		if (end !== last) full = false;
		const words: string[] = [];
		const selected = runs.filter((el) => {
			const index = Number(el.dataset.readerWord);
			if (index < start || index > end) return false;
			words[index - start] = (words[index - start] ?? '') + el.textContent;
			return true;
		});
		if (!selected.length) return null;
		lines.push(start === 0 && end === last ? row.dataset.copyText! : words.join(' '));
		const range = document.createRange();
		range.setStartBefore(selected[0]!);
		range.setEndAfter(selected.at(-1)!);
		ranges.push(range);
		pieces.push(...selected);
	}
	const first = pieces[0],
		last = pieces.at(-1);
	if (!first || !last) return null;
	const a = first.getClientRects()[0],
		b = Array.from(last.getClientRects()).at(-1);
	if (!a || !b) return null;
	const viewport = column.getBoundingClientRect();
	const visible = (rect: DOMRect) => rect.bottom > viewport.top && rect.top < viewport.bottom;
	const rtl = getComputedStyle(first).direction === 'rtl';
	const grips: Grips = {
		start: { x: rtl ? a.right : a.left, y: a.top, height: a.height, visible: visible(a) },
		end: { x: rtl ? b.left : b.right, y: b.top, height: b.height, visible: visible(b) }
	};
	const [book, chapter] = scope.dataset.chapterKey!.split(':').map(Number);
	const passage: Passage = {
		book: book!,
		chapter: chapter!,
		verse: from.verse,
		endVerse: to.verse,
		printedEnd: Number(tail.dataset.verseEnd),
		excerpt: !full,
		limits: { resourceId: column.dataset.resourceId!, startWord: from.word, endWord: to.word },
		column: Number(column.dataset.flowColumnIndex),
		text: lines.join('\n')
	};
	// A wrapped verse can span the full column even when both grips sit on the left.
	const rects = ranges.map((range) => range.getBoundingClientRect());
	const left = Math.min(...rects.map((rect) => rect.left));
	const right = Math.max(...rects.map((rect) => rect.right));
	const top = Math.max(a.top, viewport.top);
	const bottom = Math.min(b.bottom, viewport.bottom);
	if (bottom <= top) return null;
	const bounds = new DOMRect(left, top, right - left, bottom - top);
	return {
		grips,
		ranges,
		pieces,
		passage,
		bounds,
		anchor: head.querySelector<HTMLElement>(numberSelector) ?? first
	};
}

type Press = {
	id: number;
	x: number;
	y: number;
	origin: Hit;
	fixed: WordPoint;
	grip?: Grip;
	drag: boolean;
	held: boolean;
	number: HTMLElement | null;
	strong: boolean;
};

/** One pointer owner for the entire workspace, scoped to a single rendered Bible chapter.
 * Browser touch selection and keyboard/modifier link activation are left alone. */
export function mousePassages(root: HTMLElement, ui: Callbacks) {
	let active: Extent | null = null;
	let view: ReturnType<typeof measure> = null;
	let press: Press | null = null;
	let timer: number | undefined;
	let suppressClick = false;
	const abort = new AbortController();
	const options = { capture: true, signal: abort.signal };
	const highlightName = 'akribos-passage';

	function erase() {
		if (CSS.highlights) CSS.highlights.delete(highlightName);
		else view?.pieces.forEach((word) => word.classList.remove('passage-fallback'));
	}
	function clear() {
		window.clearTimeout(timer);
		press = null;
		active = null;
		erase();
		view = null;
		ui.paint(null);
		ui.close();
	}
	function paint(extent: Extent) {
		const next = measure(extent);
		if (!next) return clear();
		erase();
		active = extent;
		view = next;
		if (CSS.highlights) CSS.highlights.set(highlightName, new Highlight(...view.ranges));
		else view.pieces.forEach((word) => word.classList.add('passage-fallback'));
		ui.paint(view.grips);
	}
	function show(trigger: HTMLElement | null, focus: boolean) {
		if (!view) return;
		// The first printed verse may have both a chapter and a verse link.
		// Return focus to the actual trigger, not the first link in DOM order.
		const anchor = trigger && active?.scope.contains(trigger) ? trigger : view.anchor;
		// A prevented pointerdown leaves the previous note editor or search input
		// focused. Give Ctrl+C to the selected passage when the gesture completes.
		if (!focus) anchor.focus({ preventScroll: true });
		ui.show(anchor, view.passage, view.bounds, focus);
	}
	function extend(hit: Hit) {
		if (!view || !active || view.passage.excerpt || active.scope !== hit.scope) return clear();
		const { from, to } = active.span;
		const next = whole(hit).span;
		if (hit.printedEnd + 1 === from.verse)
			paint({ scope: hit.scope, span: { from: next.from, to } });
		else if (view.passage.printedEnd + 1 === hit.point.verse)
			paint({ scope: hit.scope, span: { from, to: next.to } });
		else clear();
	}
	function down(event: PointerEvent) {
		suppressClick = false;
		if (
			event.pointerType !== 'mouse' ||
			event.button !== 0 ||
			event.ctrlKey ||
			event.shiftKey ||
			event.metaKey ||
			event.altKey
		)
			return;
		const target = event.target;
		if (!(target instanceof Element)) return;
		const grip = target.closest<HTMLElement>('[data-passage-grip]')?.dataset.passageGrip;
		if (!grip && !root.contains(target)) return;
		const number = target.closest<HTMLElement>(numberSelector);
		const origin = grip
			? atWord(view?.pieces[0] ?? null)
			: number
				? atWord(number.closest('.flow-verse')?.querySelector(wordSelector) ?? null)
				: atPoint(target, event.clientX, event.clientY);
		if (!origin || (grip && !active)) return;
		const fixed =
			grip && active ? (grip === 'start' ? active.span.to : active.span.from) : origin.point;
		const start: Press = {
			id: event.pointerId,
			x: event.clientX,
			y: event.clientY,
			origin,
			fixed,
			grip: grip ? view?.grips[grip === 'start' ? 'start' : 'end'] : undefined,
			drag: !!grip,
			held: false,
			number,
			strong: !!target.closest('button.strong')
		};
		press = start;
		event.preventDefault();
		window.getSelection()?.removeAllRanges();
		if (grip) return;
		timer = window.setTimeout(() => {
			if (press !== start) return;
			start.held = true;
			const { scope, point } = origin;
			const resource = scope.closest<HTMLElement>('.flow-column')?.dataset.resourceId;
			const saved =
				!number && resource ? ui.saved(scope.dataset.chapterKey!, resource, point) : undefined;
			// A saved excerpt wins on first hold, including a hit in a later verse.
			// A deliberate second hold inside that selection still picks a single word.
			const selected = active?.scope === scope ? active.span : null;
			const inside =
				selected && point.verse >= selected.from.verse && point.verse <= selected.to.verse;
			if (saved && (!selected || !sameSpan(selected, saved))) paint({ scope, span: saved });
			else if (inside && !number) paint({ scope, span: ordered(point, point) });
			else paint(whole(origin));
		}, 450);
	}
	function move(event: PointerEvent) {
		const current = press;
		if (!current || event.pointerId !== current.id) return;
		if (!current.drag) {
			if (Math.hypot(event.clientX - current.x, event.clientY - current.y) < 5) return;
			window.clearTimeout(timer);
			current.drag = true;
		}
		// Both knobs sit in the line gap. Horizontal adjustments belong to
		// the grip's text line, even when the pointer touches the next line.
		const { grip } = current;
		const y =
			grip && Math.abs(event.clientY - current.y) < grip.height / 2
				? grip.y + grip.height / 2
				: event.clientY;
		const target = document
			.elementsFromPoint(event.clientX, y)
			.find((el) => !el.hasAttribute('data-passage-grip'));
		const hit = atPoint(target ?? null, event.clientX, y);
		if (!hit || hit.scope !== current.origin.scope) return;
		const fixed = current.grip ? current.fixed : toward(current.origin, hit.point);
		const span = ordered(fixed, toward(hit, fixed));
		if (active?.scope === hit.scope && sameSpan(active.span, span)) return;
		paint({ scope: hit.scope, span });
	}
	function up(event: PointerEvent) {
		if (!press || event.pointerId !== press.id) return;
		window.clearTimeout(timer);
		const current = press;
		press = null;
		if (!current.drag && !current.held) {
			if (current.strong) return clear();
			if (active) extend(current.origin);
			else if (current.number) paint(whole(current.origin));
			else return;
		}
		suppressClick = true;
		show(current.number, !!current.number && !current.drag && !current.held);
	}

	window.addEventListener('pointerdown', down, options);
	window.addEventListener('pointermove', move, options);
	window.addEventListener('pointerup', up, options);
	window.addEventListener(
		'pointercancel',
		() => {
			if (press) clear();
		},
		options
	);
	window.addEventListener(
		'click',
		(event) => {
			if (!suppressClick || !event.detail) return;
			suppressClick = false;
			event.preventDefault();
			event.stopImmediatePropagation();
		},
		options
	);
	window.addEventListener(
		'keydown',
		(event) => {
			if ((press || active) && event.key === 'Escape') clear();
		},
		options
	);
	window.addEventListener(
		'blur',
		() => {
			if (press) clear();
		},
		{ signal: abort.signal }
	);
	root.addEventListener(
		'scroll',
		(event) => {
			if (!active || !(event.target instanceof Element) || !event.target.contains(active.scope))
				return;
			paint(active);
			if (view && !press) ui.position(view.bounds);
		},
		options
	);
	window.addEventListener(
		'resize',
		() => {
			if (active) clear();
		},
		options
	);
	return {
		get passage() {
			return view?.passage;
		},
		menuClosed() {
			if (!press && active) clear();
		},
		destroy() {
			abort.abort();
			clear();
		}
	};
}
