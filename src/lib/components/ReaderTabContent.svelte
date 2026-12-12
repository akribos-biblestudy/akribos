<script
	lang="ts"
	generics="Column extends { activeTab: ReaderTab; resource: { id: string; sourceRevision: string | null } }, Stream"
>
	import { untrack, type Snippet } from 'svelte';
	import type { ReaderTab } from '$lib/reader/workspace';

	let {
		column,
		stream,
		tabs,
		children
	}: {
		column: Column;
		stream: Stream;
		tabs: ReaderTab[];
		children: Snippet<[Column, Stream]>;
	} = $props();

	function current() {
		return {
			key: JSON.stringify([
				column.activeTab.id,
				column.resource.id,
				column.resource.sourceRevision
			]),
			column,
			stream
		};
	}

	// Keep only the most recently viewed neighbour of this tile. Reuse never decides
	// which tab may be opened: the server supplies the current tab and allowed tabs.
	let views = $state.raw([untrack(current)]);
	$effect.pre(() => {
		const next = current();
		const previous = untrack(() => views).find(
			(view) =>
				view.column.activeTab.id !== next.column.activeTab.id &&
				tabs.some(
					(tab) => tab.id === view.column.activeTab.id && tab.resourceId === view.column.resource.id
				)
		);
		views = previous ? [next, previous] : [next];
	});

	// Detached content keeps its Svelte bindings but cannot be found by the reader's
	// verse selectors, browser search or assistive technology. The keyed host stays put.
	function display(host: HTMLElement, active: boolean) {
		const content = host.firstElementChild!;
		function update(visible: boolean) {
			if (!visible) content.remove();
			else if (content.parentNode !== host) host.append(content);
		}
		update(active);
		return { update };
	}
</script>

{#each views as view, index (view.key)}
	<div class="contents" use:display={index === 0}>
		<div class="contents">{@render children(view.column, view.stream)}</div>
	</div>
{/each}
