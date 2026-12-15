import { version as packageVersion } from '../../package.json';
import { newsAppVersion } from '$lib/server/news/app-version';
import { latestWebReleaseTag, newestUnread } from '$lib/server/news/posts';
import { getDb } from '$lib/server/db';
import { listSavedReaderWorkspaces } from '$lib/server/repositories/saved-reader-workspaces';
import { workspaceColumns, writeWorkspaceCompatibilityCookies } from '$lib/server/reader-workspace';
import { resolveReaderWorkspaceContext } from '$lib/server/reader-workspace-context';
import {
	readFontScale,
	readTheme,
	writeFontScale,
	writeTheme
} from '$lib/server/reader-preferences';
import { readTourGuestDone } from '$lib/server/tour-preferences';
import { isAppEditorPath } from '$lib/app/editor-route';
import { workspaceFromColumns } from '$lib/reader/workspace';
import type { SavedWorkspaceSummary } from '$lib/reader/saved-workspaces';
import type { ReadableResource } from '$lib/server/repositories/resources';

/**
 * Data every page needs: the available translations and the reader's column selection.
 *
 * The layout and the Reader page share one workspace lookup and run concurrently.
 */
export async function load({ cookies, locals, url, request }) {
	// The embedded editor has no Reader. In particular, do not resolve a saved
	// workspace here: even a GET could otherwise initialize the browser layout.
	if (isAppEditorPath(url.pathname)) {
		return {
			appEditor: true,
			siteVersion: packageVersion,
			unreadNews: null,
			initializeReaderWorkspace: false,
			savedWorkspaces: [] as SavedWorkspaceSummary[],
			activeSavedWorkspaceId: null,
			activeSavedWorkspaceVersion: null,
			activeSavedWorkspaceContentVersion: null,
			bibles: [] as ReadableResource[],
			defaultBibleId: null,
			copyReferencePosition: locals.user?.copyReferencePosition ?? 'before',
			copyIncludeSource: locals.user?.copyIncludeSource ?? false,
			previewBibleId: null,
			readerResources: [] as ReadableResource[],
			columns: [] as string[],
			workspace: workspaceFromColumns([]),
			readerFontScale: readFontScale(cookies, locals.user?.readerFontScale),
			theme: readTheme(cookies, locals.user?.theme),
			user: locals.user ? { ...locals.user, readerWorkspace: null, readerColumns: [] } : null,
			tourGuestDone: true
		};
	}
	if (cookies.get('analytics-consent') !== undefined)
		cookies.delete('analytics-consent', { path: '/' });
	const db = getDb();
	// Write compatibility cookies as soon as the shared workspace resolves. Waiting for
	// release metadata first could overwrite a newer Reader redirect with the previous state.
	const context = await resolveReaderWorkspaceContext({ cookies, locals });
	const {
		resources: readerResources,
		workspace,
		awaitingInitialViewport: initializeReaderWorkspace
	} = context;
	const columns = workspaceColumns(workspace);
	if (!locals.localReader && !initializeReaderWorkspace)
		writeWorkspaceCompatibilityCookies(cookies, workspace);
	const readerFontScale = readFontScale(cookies, locals.user?.readerFontScale);
	writeFontScale(cookies, readerFontScale);
	const theme = readTheme(cookies, locals.user?.theme);
	if (theme) writeTheme(cookies, theme);

	const bibles = readerResources.filter((resource) => resource.kind === 'bible');
	const [unreadNews, webTag, savedWorkspaces] = await Promise.all([
		locals.user ? newestUnread(db, locals.user.id, newsAppVersion(request)) : null,
		latestWebReleaseTag(db),
		locals.user && !locals.localReader
			? listSavedReaderWorkspaces(db, locals.user.id, locals.sessionId!, context.selection)
			: []
	]);
	const defaultBibleId = bibles.some((bible) => bible.id === locals.user?.defaultBibleId)
		? locals.user!.defaultBibleId
		: null;
	return {
		appEditor: false,
		siteVersion: webTag ?? packageVersion,
		unreadNews,
		initializeReaderWorkspace,
		savedWorkspaces,
		...context.selection,
		bibles,
		defaultBibleId,
		copyReferencePosition: locals.user?.copyReferencePosition ?? 'before',
		copyIncludeSource: locals.user?.copyIncludeSource ?? false,
		previewBibleId: defaultBibleId ?? bibles[0]?.id ?? null,
		readerResources,
		columns,
		workspace,
		readerFontScale,
		theme,
		user:
			locals.localReader && locals.user
				? { ...locals.user, readerWorkspace: null, readerColumns: [] }
				: locals.user,
		tourGuestDone: readTourGuestDone(cookies)
	};
}
