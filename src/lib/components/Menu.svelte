<script lang="ts">
	import type { Snippet } from 'svelte';

	/**
	 * A popup menu anchored to an element.
	 *
	 * Built on the native `popover` attribute where the browser has one, so the menu is painted in the
	 * top layer and cannot be clipped by an ancestor's overflow — which matters in the reader, where
	 * the anchor is a verse number deep inside a CSS grid. `popover="auto"` also brings outside-click
	 * dismissal and Escape without a keydown listener of our own.
	 *
	 * Where that API is missing the same menu opens as a plain fixed-position element and the
	 * dismissal is handled here. This is not hypothetical: the browser built into an e-ink reader runs
	 * a Chromium older than the 114 that brought `popover`, while everything else about the app works
	 * there. Two things follow from having to survive such a browser. `openAt()` must not ask
	 * `matches(':popover-open')`, because an unknown pseudo-class throws a `SyntaxError` out of
	 * `matches()` — which aborts the open with no menu and nothing the reader can see. And a closed
	 * menu is hidden by the `open` class rather than by `:popover-open`, because a rule whose selector
	 * cannot be parsed is dropped whole, which would leave every menu permanently open on the page.
	 *
	 * Native popovers run in `manual` mode so their light-dismiss step cannot close a menu on the
	 * trigger's pointerdown just before `openAt()` receives the ensuing click and opens it again. The
	 * shared dismissal listeners below provide the same outside-click and Escape behaviour while being
	 * able to exclude the current anchor reliably.
	 *
	 * Open it from the parent through `bind:this`:
	 *
	 *   <Menu bind:this={menu}>…</Menu>
	 *   <button onclick={(event) => menu.openAt(event.currentTarget)}>…</button>
	 */
	let {
		label,
		minWidth = '12rem',
		onClose,
		children
	}: {
		/** Accessible name for the menu itself. */
		label: string;
		/** Preferred minimum width, clamped to the viewport. */
		minWidth?: string;
		onClose?: () => void;
		children: Snippet;
	} = $props();

	let element: HTMLDivElement | undefined = $state();
	let anchor: HTMLElement | null = null;
	let open = $state(false);
	let restoreFocusOnClose = true;
	let selectionBounds: DOMRect | undefined;
	let anchorPoint: { x: number; y: number } | undefined;
	let portalHome: { parent: Node; next: ChildNode | null } | null = null;

	function restorePortal(): void {
		if (!portalHome || !element) return;
		const { parent, next } = portalHome;
		parent.insertBefore(element, next?.parentNode === parent ? next : null);
		portalHome = null;
	}

	/** Resolved on first use rather than at init, so this stays safe during server rendering. */
	let popoverApi: boolean | undefined;

	/** Both halves are needed: the method to open in the top layer, the selector to read the state. */
	function hasPopoverApi(): boolean {
		popoverApi ??=
			typeof HTMLElement.prototype.showPopover === 'function' &&
			CSS.supports('selector(:popover-open)');
		return popoverApi;
	}

	// A menu destroyed while open — a navigation, say — must not leave its own listeners behind.
	$effect(() => () => {
		detachDismiss();
		restorePortal();
	});

	export function openAt(
		target: HTMLElement,
		{
			focus = true,
			bounds,
			point,
			portalToDialog = false
		}: {
			focus?: boolean;
			bounds?: DOMRect;
			point?: { x: number; y: number };
			portalToDialog?: boolean;
		} = {}
	): void {
		if (!element) return;
		const alreadyOpen = isShowing();
		// The anchor is a toggle: clicking the same button a second time closes its menu. Native
		// popovers only provide outside-click dismissal, so this small bit is ours.
		if (alreadyOpen && anchor === target && !point && !bounds) {
			close();
			return;
		}
		anchor = target;
		anchorPoint = point;
		selectionBounds = bounds;
		const dialog = portalToDialog ? target.closest('dialog') : null;
		if (dialog && !dialog.contains(element)) {
			restorePortal();
			if (element.parentNode)
				portalHome = { parent: element.parentNode, next: element.nextSibling };
			dialog.appendChild(element);
		}
		restoreFocusOnClose = focus;
		// Placed off-screen first, so measuring it does not make the page jump.
		element.style.left = '-9999px';
		element.style.top = '0px';
		if (!alreadyOpen) show();
		place();
		if (focus) items()[0]?.focus();
	}

	export function close(): void {
		if (!element || !isShowing()) return;
		if (hasPopoverApi()) element.hidePopover();
		else detachDismiss();
		finishClose();
	}

	export function reposition(bounds?: DOMRect): void {
		if (bounds) selectionBounds = bounds;
		if (isShowing()) place();
	}

	export function isOpen(): boolean {
		return open;
	}

	/**
	 * `open` only follows the `toggle` event, which the browser queues rather than dispatches on the
	 * spot, so the element itself is asked wherever it can answer.
	 */
	function isShowing(): boolean {
		if (!element) return false;
		return hasPopoverApi() ? element.matches(':popover-open') : open;
	}

	/**
	 * The class goes on before anything else, because `place()` cannot measure a menu that is still
	 * `display: none` and `items()` cannot find a focus target in one. `class:open` in the markup sets
	 * the very same class, only a flush later — it is what keeps the rule out of Svelte's unused-CSS
	 * pruning and what puts the class back should the state change from elsewhere.
	 */
	function show(): void {
		if (!element) return;
		element.classList.add('open');
		open = true;
		document.addEventListener('pointerdown', onDismissPointerDown, true);
		document.addEventListener('keydown', onDismissKeydown, true);
		if (hasPopoverApi()) {
			element.showPopover();
			return;
		}
	}

	function finishClose(): void {
		element?.classList.remove('open');
		detachDismiss();
		// A native close arrives here twice: from `close()` and again from the `toggle` event it fires.
		if (!open) return;
		open = false;
		const previous = anchor;
		anchor = null;
		anchorPoint = undefined;
		selectionBounds = undefined;
		restorePortal();
		if (restoreFocusOnClose) previous?.focus({ preventScroll: true });
		restoreFocusOnClose = true;
		onClose?.();
	}

	function detachDismiss(): void {
		document.removeEventListener('pointerdown', onDismissPointerDown, true);
		document.removeEventListener('keydown', onDismissKeydown, true);
	}

	/**
	 * What `popover="auto"` does for us elsewhere: a press outside closes the menu. The anchor is
	 * excluded, so its own click keeps toggling instead of closing and immediately reopening.
	 */
	function onDismissPointerDown(event: Event): void {
		const target = event.target as Node | null;
		if (target && (element?.contains(target) || anchor?.contains(target))) return;
		close();
	}

	/** Escape, likewise. */
	function onDismissKeydown(event: KeyboardEvent): void {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		close();
	}

	/** Keeps the menu next to its anchor, flipping above it when there is no room below. */
	function place(): void {
		if (!element || !anchor) return;

		const gap = selectionBounds ? 52 : 4;
		const margin = 8;
		const target = anchorPoint
			? { left: anchorPoint.x, top: anchorPoint.y, bottom: anchorPoint.y }
			: (selectionBounds ?? anchor.getBoundingClientRect());

		// Scrolled past its anchor: clamping would leave the menu pinned to the viewport edge, pointing
		// at nothing.
		if (target.bottom < 0 || target.top > window.innerHeight) {
			close();
			return;
		}

		const menu = element.getBoundingClientRect();

		// Leave both grips and the neighbouring lines available to the mouse.
		if (selectionBounds) {
			const { left, right, top, bottom } = selectionBounds;
			const side =
				right + 26 + menu.width < window.innerWidth - margin ? right + 26 : left - menu.width - 26;
			if (side >= margin) {
				element.style.left = `${side}px`;
				element.style.top = `${Math.max(margin, Math.min(window.innerHeight - menu.height - margin, (top + bottom - menu.height) / 2))}px`;
				return;
			}
		}
		let left = target.left;
		if (left + menu.width > window.innerWidth - margin) {
			left = window.innerWidth - menu.width - margin;
		}
		left = Math.max(margin, left);

		let top = target.bottom + gap;
		if (top + menu.height > window.innerHeight - margin) {
			const above = target.top - menu.height - gap;
			top = above >= margin ? above : Math.max(margin, window.innerHeight - menu.height - margin);
		}

		element.style.left = `${left}px`;
		element.style.top = `${top}px`;
	}

	function items(): HTMLElement[] {
		return [
			...(element?.querySelectorAll<HTMLElement>(
				'[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]'
			) ?? [])
		].filter((item) => item.offsetParent !== null && !item.matches(':disabled'));
	}

	/** The native path's own dismissal — an outside click, Escape — arrives only as this event. */
	function onToggle(event: ToggleEvent): void {
		if (event.newState === 'open') {
			open = true;
			return;
		}
		finishClose();
	}

	/** Arrow keys walk the menu; Escape and outside clicks are dismissal, handled above. */
	function onKeydown(event: KeyboardEvent): void {
		const all = items();
		if (all.length === 0) return;

		const current = all.indexOf(document.activeElement as HTMLElement);
		let next: number | null = null;

		if (event.key === 'ArrowDown') next = (current + 1) % all.length;
		else if (event.key === 'ArrowUp') next = (current - 1 + all.length) % all.length;
		else if (event.key === 'Home') next = 0;
		else if (event.key === 'End') next = all.length - 1;

		if (next !== null) {
			event.preventDefault();
			all[next]?.focus();
		}
	}
</script>

<svelte:window onscroll={() => open && place()} onresize={() => open && place()} />

<div
	bind:this={element}
	popover="manual"
	role="menu"
	aria-label={label}
	tabindex="-1"
	class="menu"
	style:--menu-min-width={minWidth}
	class:open
	ontoggle={onToggle}
	onkeydown={onKeydown}
>
	{@render children()}
</div>

<style>
	/* The user-agent stylesheet centres a popover with `inset: 0; margin: auto`; both have to go for
	   the left/top set in `place()` to mean anything. Hiding a closed menu is the `open` class's job
	   rather than `:popover-open`'s, so that it also happens in a browser that cannot parse that
	   selector and would drop the rule containing it — see the note at the top of this file. */
	.menu {
		display: none;
		position: fixed;
		inset: auto;
		margin: 0;
		z-index: 50;
		min-width: min(var(--menu-min-width), calc(100vw - 1rem));
		max-width: min(20rem, calc(100vw - 1rem));
		max-height: calc(100dvh - 1rem);
		overflow-y: auto;
		padding: 0.35rem;
		border: 1px solid var(--color-stone-200);
		border-radius: 0.75rem;
		background: var(--surface-raised);
		box-shadow:
			0 10px 15px -3px rgb(0 0 0 / 0.1),
			0 4px 6px -4px rgb(0 0 0 / 0.1);
		font-family: var(--font-sans);
		font-size: 0.8125rem;
		color: var(--color-stone-800);
	}

	.menu.open {
		display: block;
	}

	:global(.dark) .menu {
		border-color: var(--color-stone-700);
		background: var(--surface-raised);
		color: var(--color-stone-100);
	}

	/* Items are styled here rather than by every caller, so a menu looks the same wherever it opens.
	   Wrapping <form>s carry role="none" so the menu/menuitem relationship survives them. */
	.menu :global([role='menuitem']),
	.menu :global([role='menuitemradio']),
	.menu :global([role='menuitemcheckbox']) {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		width: 100%;
		padding: 0.48rem 0.6rem;
		border: 0;
		border-radius: 0.5rem;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		text-decoration: none;
		cursor: pointer;
	}

	.menu :global([role='menuitem']:hover),
	.menu :global([role='menuitem']:focus-visible),
	.menu :global([role='menuitemradio']:hover),
	.menu :global([role='menuitemradio']:focus-visible),
	.menu :global([role='menuitemcheckbox']:hover),
	.menu :global([role='menuitemcheckbox']:focus-visible) {
		background: var(--color-stone-100);
	}

	:global(.dark) .menu :global([role='menuitem']:hover),
	:global(.dark) .menu :global([role='menuitem']:focus-visible),
	:global(.dark) .menu :global([role='menuitemradio']:hover),
	:global(.dark) .menu :global([role='menuitemradio']:focus-visible),
	:global(.dark) .menu :global([role='menuitemcheckbox']:hover),
	:global(.dark) .menu :global([role='menuitemcheckbox']:focus-visible) {
		background: var(--color-stone-800);
	}

	.menu :global(form) {
		margin: 0;
	}

	.menu :global(hr) {
		margin: 0.25rem -0.25rem;
		border: 0;
		border-top: 1px solid var(--color-stone-200);
	}

	:global(.dark) .menu :global(hr) {
		border-color: var(--color-stone-700);
	}

	.menu :global(.menu-label) {
		padding: 0.375rem 0.5rem 0.125rem;
		font-size: 0.6875rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.03em;
		color: var(--color-stone-500);
	}

	.menu :global(.menu-check) {
		margin-left: auto;
		color: var(--color-accent-500);
	}
</style>
