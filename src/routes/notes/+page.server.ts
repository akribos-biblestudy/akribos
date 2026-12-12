import { fail, redirect } from '@sveltejs/kit';
import { BOOKS } from '$lib/bible/books';
import { parsePassage, passageToDbEndpoints } from '$lib/bible/passage';
import {
	GERMAN_SERMON_STARTER_TEMPLATE,
	isDocumentKind,
	isValidDocumentTitle,
	type DocumentKind
} from '$lib/notes/documents';
import {
	documentEditorUrl,
	isUuid,
	MAX_DOCUMENT_QUERY_LENGTH,
	parseOptionalRevision,
	parseRequiredRevision,
	prepareDocumentBody,
	requireDocumentUser,
	setPrivateNoStore
} from '$lib/server/documents/application';
import { getDb } from '$lib/server/db';
import {
	InvalidTagPathError,
	listDocumentTagTreeWithCounts,
	normalizeTagPath
} from '$lib/server/repositories/document-tags';
import {
	listDocumentAnchorReferenceIndex,
	listDocumentLibraryIndex,
	listDocumentLibrarySummaries
} from '$lib/server/repositories/document-reference-index';
import {
	createDocumentWithPassages,
	InvalidDocumentInputError,
	restoreDocument,
	softDeleteDocument,
	updateDocument
} from '$lib/server/repositories/documents';
import { listBibles } from '$lib/server/repositories/resources';

function cleanQuery(value: string | null): string {
	return (value ?? '').trim().slice(0, MAX_DOCUMENT_QUERY_LENGTH);
}

function defaultTitle(kind: DocumentKind): string {
	if (kind === 'sermon') return 'Neue Ausarbeitung';
	return 'Neue Notiz';
}

function readExpectedRevision(form: FormData): number | undefined | null {
	const raw = form.get('revision');
	if (raw === null || raw === '') return undefined;
	return parseOptionalRevision(raw) ?? null;
}

function revisionFailure(
	result:
		| { ok: false; reason: 'notFound' }
		| { ok: false; reason: 'conflict'; currentRevision: number }
		| { ok: false; reason: 'invalidResource'; resourceId: string }
) {
	if (result.reason === 'conflict') {
		return fail(409, { error: 'conflict' as const, currentRevision: result.currentRevision });
	}
	if (result.reason === 'invalidResource') {
		return fail(400, { error: 'invalidResource' as const, resourceId: result.resourceId });
	}
	return fail(404, { error: 'notFound' as const });
}

export async function load({ locals, url, setHeaders }) {
	setPrivateNoStore(setHeaders);
	const user = requireDocumentUser(locals.user, url);
	const db = getDb();

	const q = cleanQuery(url.searchParams.get('q'));
	const rawKind = url.searchParams.get('kind');
	const kind = rawKind && isDocumentKind(rawKind) ? rawKind : undefined;
	const tag = (url.searchParams.get('tag') ?? '').trim();
	const passageText = (url.searchParams.get('passage') ?? '').trim();
	const rawResourceId = (url.searchParams.get('resource') ?? '').trim();
	const rawBook = (url.searchParams.get('book') ?? '').trim();
	const parsedBook = /^\d{1,2}$/u.test(rawBook) ? Number(rawBook) : undefined;
	const book =
		parsedBook && BOOKS.some((candidate) => candidate.id === parsedBook) ? parsedBook : null;
	const rawYear = (url.searchParams.get('year') ?? '').trim();
	const year = /^[1-9]\d{3}$/u.test(rawYear) ? Number(rawYear) : null;
	const view = url.searchParams.get('view') === 'list' ? 'list' : 'cards';
	const deleted = url.searchParams.get('deleted') === '1';
	const filterErrors: Array<'kind' | 'tag' | 'passage' | 'resource' | 'book' | 'year'> = [];
	if (rawYear && !year) filterErrors.push('year');
	if (rawKind && !kind) filterErrors.push('kind');
	if (rawBook && !book) filterErrors.push('book');
	let normalizedTagPath: string | undefined;
	if (tag) {
		try {
			normalizedTagPath = normalizeTagPath(tag).normalizedPath;
		} catch (caught) {
			if (!(caught instanceof InvalidTagPathError)) throw caught;
			filterErrors.push('tag');
		}
	}

	const deletedMode = deleted ? 'only' : 'exclude';
	const [tagTree, bibles, referenceIndex, anchorIndex] = await Promise.all([
		listDocumentTagTreeWithCounts(db, user.id, deleted ? 'only' : 'exclude'),
		listBibles(db, locals.user?.id),
		listDocumentLibraryIndex(db, user.id, {
			kind: 'note',
			query: q || undefined,
			normalizedTagPath,
			deleted: deletedMode
		}),
		listDocumentAnchorReferenceIndex(db, user.id, {
			kind: 'note',
			deleted: deletedMode
		})
	]);
	const validBibleIds = new Set(bibles.map((bible) => bible.id));
	let resourceId: string | null | undefined;
	if (rawResourceId === 'canonical') resourceId = null;
	else if (rawResourceId) {
		if (validBibleIds.has(rawResourceId)) resourceId = rawResourceId;
		else filterErrors.push('resource');
	}

	// Notes form one product area. A still-valid legacy `kind=sermon` filter remains an empty result.
	let documents = kind === 'sermon' ? [] : referenceIndex;

	if (passageText) {
		const passage = parsePassage(passageText);
		const endpoints = passage && passageToDbEndpoints(passage);
		if (!endpoints) {
			filterErrors.push('passage');
		} else if (!rawResourceId || rawResourceId === 'canonical' || resourceId !== undefined) {
			const overlappingAnchorIds = new Set(
				anchorIndex
					.filter(
						(anchor) =>
							anchor.startKey <= endpoints.endKey &&
							anchor.endKey >= endpoints.startKey &&
							(resourceId === undefined ||
								(resourceId === null
									? anchor.resourceId === null
									: anchor.resourceId === null || anchor.resourceId === resourceId))
					)
					.map((anchor) => anchor.documentId)
			);
			documents = documents.filter(
				(document) =>
					document.ranges.some(
						(range) => range.startKey <= endpoints.endKey && range.endKey >= endpoints.startKey
					) || overlappingAnchorIds.has(document.id)
			);
		}
	}
	if (filterErrors.length > 0) documents = [];
	const yearOptions = [
		...new Set([...documents.map((document) => document.createdYear), ...(year ? [year] : [])])
	].sort((a, b) => b - a);
	if (year) documents = documents.filter((document) => document.createdYear === year);

	// The distribution follows every active library filter except its own book selection. Explicit
	// ranges and visible prose references contribute each document at most once per covered book.
	const booksByDocument = new Map(
		documents.map((document) => [document.id, new Set(document.books)])
	);
	for (const range of anchorIndex) {
		const documentBooks = booksByDocument.get(range.documentId);
		if (!documentBooks) continue;
		for (let current = range.startBook; current <= range.endBook; current += 1) {
			documentBooks.add(current);
		}
	}
	const bookCounts = BOOKS.map(({ id }) => ({
		book: id,
		count: Array.from(booksByDocument.values()).filter((books) => books.has(id)).length
	}));
	if (book) documents = documents.filter((document) => booksByDocument.get(document.id)?.has(book));

	const pageSize = 24;
	const total = documents.length;
	const pageCount = Math.max(1, Math.ceil(total / pageSize));
	const rawPage = Number(url.searchParams.get('page') ?? 1);
	const page = Math.min(pageCount, Number.isSafeInteger(rawPage) ? Math.max(1, rawPage) : 1);
	const pageIds = documents
		.slice((page - 1) * pageSize, page * pageSize)
		.map((document) => document.id);
	const summariesById = new Map(
		(await listDocumentLibrarySummaries(db, user.id, pageIds)).map((document) => [
			document.id,
			document
		])
	);
	const pageDocuments = pageIds.flatMap((id) => {
		const document = summariesById.get(id);
		return document ? [document] : [];
	});

	return {
		pagination: { page, pageSize, pageCount, total },
		// The library needs searchable excerpts, never complete private bodies in its SSR payload.
		documents: pageDocuments.map((document) => ({
			id: document.id,
			kind: document.kind,
			title: document.title,
			plainText: document.plainText.replace(/\s+/gu, ' ').trim().slice(0, 181),
			visibility: document.visibility,
			revision: document.revision,
			source: document.source,
			createdAt: document.createdAt,
			updatedAt: document.updatedAt
		})),
		tags: tagTree,
		tagTree,
		bibles,
		bookCounts,
		yearOptions,
		filters: {
			q,
			kind: kind ?? null,
			tag,
			passage: passageText,
			resourceId: rawResourceId || null,
			book,
			year,
			view,
			deleted
		},
		filterError: filterErrors[0] ?? null,
		filterErrors
	};
}

export const actions = {
	create: async ({ request, locals, url }) => {
		const user = requireDocumentUser(locals.user, url);
		const form = await request.formData();
		const rawKind = String(form.get('kind') ?? 'note');
		if (!isDocumentKind(rawKind)) return fail(400, { error: 'kind' as const });

		const rawPassage = String(form.get('passage') ?? form.get('reference') ?? '').trim();
		const parsedPassage = rawPassage ? parsePassage(rawPassage) : null;
		const endpoints = parsedPassage ? passageToDbEndpoints(parsedPassage) : null;
		if (rawPassage && !endpoints) return fail(400, { error: 'passage' as const });

		const resourceId = String(form.get('resourceId') ?? form.get('resource') ?? '').trim() || null;
		if (resourceId && !endpoints) return fail(400, { error: 'passage' as const });
		const db = getDb();
		if (resourceId) {
			const bibles = await listBibles(db, locals.user?.id);
			if (!bibles.some((bible) => bible.id === resourceId)) {
				return fail(400, { error: 'invalidResource' as const, resourceId });
			}
		}

		const title = String(form.get('title') ?? '').trim() || defaultTitle(rawKind);
		const markdown = rawKind === 'sermon' ? GERMAN_SERMON_STARTER_TEMPLATE : '';
		try {
			const created = await createDocumentWithPassages(
				db,
				user.id,
				{
					kind: rawKind,
					title,
					visibility: 'private',
					source: 'native',
					...prepareDocumentBody(markdown)
				},
				endpoints ? [{ ...endpoints, resourceId, position: 0 }] : []
			);
			if (!created.ok) return revisionFailure(created);
			const document = created.document;
			// An enhanced Reader form keeps the private id in component memory and opens the same working
			// copy in the notes sidecar. Every other create workflow retains the established redirect.
			if (form.get('readerSidecar') === '1') {
				return {
					created: true,
					documentId: document.id,
					documentTitle: document.title,
					documentKind: document.kind,
					documentSource: document.source
				};
			}
			redirect(303, documentEditorUrl(document.id, form.get('returnTo')));
		} catch (caught) {
			if (caught instanceof InvalidDocumentInputError) {
				return fail(400, { error: caught.code });
			}
			throw caught;
		}
	},

	rename: async ({ request, locals, url }) => {
		const user = requireDocumentUser(locals.user, url);
		const form = await request.formData();
		const id = String(form.get('id') ?? '');
		const title = String(form.get('title') ?? '');
		const revision = parseRequiredRevision(form.get('revision'));
		if (!isUuid(id) || id !== url.searchParams.get('edit'))
			return fail(404, { error: 'notFound' as const });
		if (!revision) return fail(400, { error: 'revision' as const });
		if (!isValidDocumentTitle(title))
			return fail(400, { renameError: 'title' as const, id, draftTitle: title.slice(0, 1000) });
		const updated = await updateDocument(getDb(), user.id, id, revision, { title });
		if (!updated.ok)
			return fail(updated.reason === 'conflict' ? 409 : 404, {
				renameError: updated.reason,
				id,
				draftTitle: title
			});
		const back = new URLSearchParams(url.search);
		back.delete('edit');
		back.delete('/rename');
		redirect(303, back.size ? `/notes?${back}` : '/notes');
	},

	softDelete: async ({ request, locals, url }) => {
		const user = requireDocumentUser(locals.user, url);
		const form = await request.formData();
		const id = String(form.get('id') ?? '');
		if (!isUuid(id)) return fail(404, { error: 'notFound' as const });
		const revision = readExpectedRevision(form);
		if (revision === null) return fail(400, { error: 'revision' as const });
		const result = await softDeleteDocument(getDb(), user.id, id, revision);
		if (!result.ok) return revisionFailure(result);
		return { saved: true, id, revision: result.revision };
	},

	restore: async ({ request, locals, url }) => {
		const user = requireDocumentUser(locals.user, url);
		const form = await request.formData();
		const id = String(form.get('id') ?? '');
		if (!isUuid(id)) return fail(404, { error: 'notFound' as const });
		const revision = readExpectedRevision(form);
		if (revision === null) return fail(400, { error: 'revision' as const });
		const result = await restoreDocument(getDb(), user.id, id, revision);
		if (!result.ok) return revisionFailure(result);
		return { saved: true, id, revision: result.revision };
	}
};
