import { drainBackground } from '$lib/server/background';
import { isUuid } from '$lib/server/documents/application';
import { DEFAULT_PDF_TEMPLATE } from '$lib/notes/pdf-templates';
import { redirect, type Handle, type ServerInit } from '@sveltejs/kit';
import { getDb, closeDb } from '$lib/server/db';
import { resolveSession } from '$lib/server/auth/session';
import { failInterruptedJobs } from '$lib/server/import/jobs';
import { pruneExpiredSessions } from '$lib/server/auth/session';
import { logger } from '$lib/server/logger';
import { authenticateApiRequest, type ApiAuth } from '$lib/server/api/gate';
import { checkApiRateLimit, KEYED_LIMIT, TRUSTED_LIMIT } from '$lib/server/api/rate-limit';
import { startApiMaintenance } from '$lib/server/api/maintenance';
import { apiError } from '$lib/server/api/errors';
import { cleanStaleStagedFiles, failInterruptedBackupJobs } from '$lib/server/backup/jobs';
import { startNewsWorker, stopNewsWorker } from '$lib/server/news/delivery';
import { startBackupScheduler, stopBackupScheduler } from '$lib/server/backup/scheduler';
import { backfillHebrewTranslations } from '$lib/server/import/backfill-hebrew-translations';
import { backfillDocumentBodyReferenceIndexes } from '$lib/server/repositories/document-reference-index';
import {
	backfillDocumentFootnotes,
	DocumentFootnoteBackfillError
} from '$lib/server/documents/footnote-backfill';
import { backfillResourceRevisions } from '$lib/server/import/backfill-resource-revisions';
import {
	backfillDocumentTables,
	DocumentTableBackfillError
} from '$lib/server/documents/table-backfill';
import { backfillTskResourceKind } from '$lib/server/import/backfill-tsk-kind';
import { recordWebVisit } from '$lib/server/repositories/users';
import { isWebDocumentVisit } from '$lib/server/web-visits';

/**
 * Runs once when the server starts.
 *
 * An import that was running when the process stopped can neither continue nor be trusted, so it is
 * marked as failed; leaving it at "running" would be indistinguishable from one that is working.
 */
export const init: ServerInit = async () => {
	const db = getDb();
	try {
		const reclassified = await backfillTskResourceKind(db);
		if (reclassified) logger.info({ reclassified }, 'TSK cross-reference category corrected');
	} catch (error) {
		logger.warn({ err: error }, 'TSK category backfill skipped');
	}
	try {
		await failInterruptedJobs(db);
		await failInterruptedBackupJobs(db);
		await pruneExpiredSessions(db);
		await cleanStaleStagedFiles();
	} catch (error) {
		// A database that is not up yet must not stop the server from booting: the healthcheck will
		// report unhealthy until it is, which is the signal the deployment watches.
		logger.warn({ err: error }, 'startup housekeeping skipped');
	}
	try {
		const result = await backfillDocumentFootnotes(db);
		if (result.updatedDocuments || result.updatedPublications || result.warnings)
			logger.info(result, 'document footnotes repaired');
	} catch (error) {
		logger.warn(
			{
				name: 'DocumentFootnoteBackfillError',
				code: error instanceof DocumentFootnoteBackfillError ? error.code : undefined
			},
			'document footnote backfill skipped'
		);
	}
	try {
		const result = await backfillDocumentTables(db);
		if (result.updatedDocuments || result.updatedPublications || result.warnings)
			logger.info(result, 'document tables repaired');
	} catch (error) {
		logger.warn(
			{
				name: 'DocumentTableBackfillError',
				code: error instanceof DocumentTableBackfillError ? error.code : undefined
			},
			'document table backfill skipped'
		);
	}
	try {
		const indexedDocuments = await backfillDocumentBodyReferenceIndexes(db);
		if (indexedDocuments > 0) {
			logger.info({ indexedDocuments }, 'document Bible-reference index backfilled');
		}
	} catch (error) {
		// Missing/outdated index rows have a read-only parsing fallback, so an unexpected legacy body must
		// not prevent the server from starting or the unrelated housekeeping above from completing.
		logger.warn({ err: error }, 'document Bible-reference index backfill skipped');
	}

	try {
		const translatedEntries = await backfillHebrewTranslations(db);
		if (translatedEntries > 0)
			logger.info({ translatedEntries }, 'Hebrew lexicon translations backfilled');
	} catch (error) {
		// The original edition stays readable when enrichment is temporarily unavailable.
		logger.warn({ err: error }, 'Hebrew lexicon translation backfill skipped');
	}

	try {
		const revisedResources = await backfillResourceRevisions(db);
		if (revisedResources > 0)
			logger.info({ revisedResources }, 'resource source revisions backfilled');
	} catch (error) {
		logger.warn({ err: error }, 'resource source revision backfill skipped');
	}

	// Outside the try/catch above: a database that is briefly unreachable at boot must not permanently
	// leave the site without a scheduler until the next deploy.
	startBackupScheduler(db);
	const stopApiMaintenance = startApiMaintenance(db);
	startNewsWorker(db);
	// adapter-node emits this after draining HTTP. Stop new ticks before waiting
	// for existing jobs, then release the sockets that otherwise hold Node open.
	process.once('sveltekit:shutdown', () => {
		stopApiMaintenance();
		stopNewsWorker();
		stopBackupScheduler();
		void drainBackground()
			.then(closeDb)
			.catch(() => logger.warn('Failed to close database connections during shutdown'));
	});
};

/**
 * Request pipeline: resolve the session, guard the admin area, log slow requests.
 *
 * The admin guard lives here rather than in each route so a new admin page cannot be added without
 * protection by forgetting a check.
 */
export const handle: Handle = async ({ event, resolve }) => {
	const recovered = recoverMalformedUri(event.url);
	// A plain Response rather than `redirect()`: thrown this early, before any `await`, it turns into
	// an unhandled rejection instead of a redirect — `redirect()` further down (past the session
	// lookup's `await`) is unaffected.
	if (recovered) return new Response(null, { status: 301, headers: { location: recovered } });

	const db = getDb();
	const session = await resolveSession(db, event.cookies);
	event.locals.user = session?.user ?? null;
	event.locals.sessionId = session?.sessionId ?? null;
	event.locals.pdfTemplate = session?.pdfTemplate ?? DEFAULT_PDF_TEMPLATE;
	const browserTabId = event.request.headers.get('x-reader-browser-tab');
	if (browserTabId && isUuid(browserTabId)) event.locals.readerBrowserTabId = browserTabId;
	const sourceTabId = event.request.headers.get('x-reader-browser-source');
	if (sourceTabId && isUuid(sourceTabId)) event.locals.readerBrowserSourceId = sourceTabId;

	if (event.url.pathname.startsWith('/admin')) {
		if (!event.locals.user) {
			redirect(303, `/login?redirectTo=${encodeURIComponent(event.url.pathname)}`);
		}
		if (event.locals.user.role !== 'admin') {
			// 404 rather than 403: the existence of the admin area is not worth confirming.
			return protectAuthenticatedResponse(
				event.locals.user,
				new Response('Not found', { status: 404 })
			);
		}
	}

	event.locals.apiAuth = null;
	if (event.url.pathname.startsWith('/api/v1/')) {
		const gated = await guardApiRequest(event.request, event.getClientAddress());
		if (gated instanceof Response) return protectAuthenticatedResponse(event.locals.user, gated);
		event.locals.apiAuth = gated;
	}

	const started = Date.now();
	const response = await resolve(event);
	if (process.env.ORIGIN === 'https://dev.akribos.de') {
		response.headers.set('x-robots-tag', 'noindex, nofollow');
	}
	const duration = Date.now() - started;
	if (event.locals.user && isWebDocumentVisit(event, response)) {
		try {
			await recordWebVisit(db, event.locals.user.id);
		} catch {
			logger.warn('Failed to update the last website visit');
		}
	}

	// The root layout contains the signed-in user's identity and reader preferences. A child route can
	// legitimately make its anonymous representation publicly cacheable (reader chapters, published
	// published notes, and so on), but that header must never make the personalised SSR response eligible for
	// a shared cache. Keeping this final guard in the request pipeline makes the privacy invariant apply
	// to new routes automatically instead of relying on every page author to remember it.
	protectAuthenticatedResponse(event.locals.user, response);
	if (event.locals.apiAuth?.kind === 'key' && event.locals.apiAuth.apiKey.scope === 'personal') {
		response.headers.set('cache-control', 'private, no-store');
	}

	if (duration > 500) {
		const path = event.url.pathname.replace(/^\/login\/verify\/[^/]+/, '/login/verify/[token]');
		logger.warn({ path, duration, status: response.status }, 'slow request');
	}

	return response;
};

/** Applies the shared-cache guard even to responses that short-circuit before `resolve()`. */
function protectAuthenticatedResponse(user: App.Locals['user'], response: Response): Response {
	if (user) response.headers.set('cache-control', 'private, no-store');
	return response;
}

/**
 * Authenticates and rate-limits a request to the public API, returning either the resolved
 * `ApiAuth` to stash on `event.locals` or a `Response` to short-circuit with (401 or 429).
 */
async function guardApiRequest(
	request: Request,
	clientAddress: string
): Promise<ApiAuth | Response> {
	const db = getDb();
	const gate = await authenticateApiRequest(db, request, clientAddress);
	if (!gate.ok) {
		const message =
			gate.code === 'missing_api_key'
				? 'This request needs an API key. See https://akribos.de/api for how to get one.'
				: 'This API key is invalid or has been revoked.';
		return apiError(gate.status, gate.code, message);
	}

	const limit = gate.auth.kind === 'key' ? KEYED_LIMIT : TRUSTED_LIMIT;
	const rate = await checkApiRateLimit(db, gate.rateLimitSubject, limit);
	if (!rate.allowed) {
		const response = apiError(429, 'rate_limited', 'Too many requests. Try again shortly.');
		response.headers.set('Retry-After', String(rate.retryAfterSeconds));
		return response;
	}

	return gate.auth;
}

/**
 * Some old browsers and stale bookmarked links percent-encode non-ASCII characters as Latin-1 (e.g.
 * "ö" as `%F6`) instead of UTF-8 (`%C3%B6`). SvelteKit's router rejects that outright with a 400
 * before any route runs, so it has to be recovered here: reinterpret the escapes as Latin-1 — whose
 * codepoints (0–255) already agree with Unicode — and redirect to the correctly UTF-8-encoded URL.
 */
function recoverMalformedUri(url: URL): string | null {
	try {
		decodeURI(url.pathname);
		return null;
	} catch {
		const recovered = url.pathname.replace(/%[0-9A-Fa-f]{2}/g, (hex) =>
			String.fromCharCode(parseInt(hex.slice(1), 16))
		);
		return `${encodeURI(recovered)}${url.search}`;
	}
}
