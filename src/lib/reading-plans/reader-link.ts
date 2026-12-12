import { referencePath, type VerseRef } from '$lib/bible/reference';
import {
	activeReaderTab,
	activateReaderTab,
	addReaderTab,
	normalizeReaderWorkspace,
	setReaderTabReference,
	type ReaderWorkspace
} from '$lib/reader/workspace';
import {
	decodeReaderUrlState,
	encodeReaderUrlState,
	readerUrl,
	readReaderNotesFilters
} from '$lib/reader/url-state';

export function planReaderLink(
	reference: VerseRef,
	workspace: ReaderWorkspace,
	resources: readonly { id: string; kind: string }[],
	returnTo: string | null
) {
	const path = referencePath(reference);
	const previous = new URL(returnTo ?? '/', 'http://akribos.local');
	const state = decodeReaderUrlState(previous);
	let targetWorkspace = state
		? normalizeReaderWorkspace(
				state.workspace,
				resources.map((r) => r.id)
			)
		: workspace;
	const bibles = new Set(resources.filter((r) => r.kind === 'bible').map((r) => r.id));
	const tiles = [...targetWorkspace.tiles].sort(
		(a, b) =>
			Number(b.id === targetWorkspace.focusedTileId) -
			Number(a.id === targetWorkspace.focusedTileId)
	);
	const active = tiles
		.map((tile) => ({ tile, tab: activeReaderTab(tile) }))
		.find(({ tab }) => tab && bibles.has(tab.resourceId));
	let tile =
		active?.tile ?? tiles.find((t) => t.tabs.some((tab) => bibles.has(tab.resourceId))) ?? tiles[0];
	if (!tile) return path;
	let tab = active?.tab ?? tile.tabs.find((t) => bibles.has(t.resourceId));
	if (!tab) {
		const bible = bibles.values().next().value;
		if (!bible) return path;
		targetWorkspace = addReaderTab(targetWorkspace, tile.id, bible, () => 'leseplan-bibel');
		tile = targetWorkspace.tiles.find((t) => t.id === tile!.id)!;
		tab = activeReaderTab(tile) ?? undefined;
	}
	if (!tab) return path;
	targetWorkspace = activateReaderTab(targetWorkspace, tile.id, tab.id);
	targetWorkspace = setReaderTabReference(targetWorkspace, tile.id, tab.id, reference);
	const searches = { ...state?.searchQueries };
	delete searches[tab.id];
	return readerUrl(
		path,
		encodeReaderUrlState(targetWorkspace, searches, readReaderNotesFilters(previous.searchParams))
	);
}
