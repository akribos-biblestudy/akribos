import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import * as runtime from '../config.ts';
import { createDb } from '../db/client.ts';
import { newsPosts, newsReads } from '../db/schema.ts';
import { logger } from '../logger.ts';
import { latestWebReleaseTag, newsPage } from './posts.ts';
import { syncGitHubReleases } from './releases.ts';

const settings = runtime.config();
const { db, client } = createDb(settings.DATABASE_URL, { max: 1 });
const config = vi.spyOn(runtime, 'config');
const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
beforeAll(async () => {
	for (const table of ['news_posts', 'news_reads']) {
		await db.execute(
			sql`create temporary table ${sql.identifier(table)} (like public.${sql.identifier(table)} including all)`
		);
	}
});
beforeEach(async () => {
	config.mockReturnValue({ ...settings, ORIGIN: 'https://akribos.de' });
	await db.execute(sql`truncate pg_temp.news_posts, pg_temp.news_reads`);
	warn.mockClear();
});
afterAll(async () => {
	config.mockRestore();
	warn.mockRestore();
	await client.end();
});

const web = 'https://api.github.com/repos/akribos-biblestudy/akribos/releases';
const app = 'https://api.github.com/repos/akribos-biblestudy/akribos-app/releases';
const first = '?per_page=100&page=1';
const release = {
	id: 42,
	name: 'Akribos 0.8.1',
	tag_name: 'v0.8.1',
	published_at: '2026-12-11T11:52:58Z',
	draft: false,
	prerelease: false,
	body: '## Neu\n\n- **Lesen**'
};
const preview = {
	...release,
	id: 43,
	name: null,
	tag_name: 'v0.9.0',
	published_at: '2026-12-12T08:00:00Z',
	prerelease: true
};

async function post(key: string) {
	const [row] = await db.select().from(newsPosts).where(eq(newsPosts.releaseKey, key));
	return row;
}

it.each([
	['https://dev.akribos.de', true],
	['https://akribos.de', false],
	['https://dev.akribos.de.example.org', false],
	['http://dev.akribos.de', false]
] as const)(
	'uses only the configured dev origin for prereleases in news and version (%s)',
	async (origin, dev) => {
		config.mockReturnValue({ ...settings, ORIGIN: origin });
		await syncGitHubReleases(db, async (url) =>
			Response.json(
				url === web + first
					? [release, preview, { ...preview, id: 44, draft: true, published_at: null }]
					: [{ ...preview, tag_name: 'v1.0.0', published_at: '2026-12-12T09:00:00Z' }]
			)
		);
		const { entries } = await newsPage(db, null, 1, null);
		expect(entries.map((entry) => entry.releaseTag)).toEqual(
			dev ? ['v1.0.0', preview.tag_name, release.tag_name] : [release.tag_name]
		);
		expect(await latestWebReleaseTag(db)).toBe(dev ? preview.tag_name : release.tag_name);
		expect(warn).not.toHaveBeenCalled();
	}
);

it('confirms an empty dev history against the public list including prereleases', async () => {
	config.mockReturnValue({ ...settings, ORIGIN: 'https://dev.akribos.de' });
	await syncGitHubReleases(db, async () => Response.json([preview]));
	await syncGitHubReleases(db, async (url) =>
		Response.json(url === web + '?per_page=1' ? [preview] : [])
	);
	expect(await latestWebReleaseTag(db)).toBe(preview.tag_name);
	expect((await post('app:43'))?.withdrawnAt).toBeInstanceOf(Date);
	expect(warn).toHaveBeenCalledTimes(1);
});

it('keeps stable IDs and receipts across edits, withdrawal and republication, independently per source', async () => {
	const manual = { id: randomUUID(), title: 'Neues Video', body: 'Video' };
	await db.insert(newsPosts).values(manual);
	const both: typeof fetch = async () => Response.json([release]);
	await syncGitHubReleases(db, both);
	const original = await post('app:42');
	expect(original).toMatchObject({
		title: 'Akribos App v0.8.1',
		releaseTag: release.tag_name,
		releaseRepo: 'app',
		body: release.body,
		publishedAt: new Date(release.published_at),
		mailQueuedAt: null,
		withdrawnAt: null
	});
	const receipt = { postId: original!.id, userId: randomUUID() };
	await db.insert(newsReads).values(receipt);
	const corrected = { ...release, tag_name: 'v0.8.2', name: 'Neue Ansicht', body: 'Neu' };
	await syncGitHubReleases(db, async (input) =>
		Response.json(input === app + first ? [corrected] : [release])
	);
	expect(await post('app:42')).toMatchObject({
		id: original!.id,
		title: 'Akribos App v0.8.2 – Neue Ansicht',
		body: 'Neu'
	});
	await syncGitHubReleases(db, async (input) =>
		Response.json(
			input === app + first
				? [
						{ ...release, prerelease: true },
						{ ...release, id: 43, draft: true, published_at: null },
						{ ...release, id: 44, body: null, name: null }
					]
				: [release]
		)
	);
	expect((await post('app:42'))?.withdrawnAt).toBeInstanceOf(Date);
	expect(await post('app:43')).toBeUndefined();
	expect(await post('web:42')).toMatchObject({ title: 'Akribos Web v0.8.1', withdrawnAt: null });
	await syncGitHubReleases(db, both);
	await syncGitHubReleases(db, both);
	expect(await post('app:42')).toEqual(original);
	expect((await post('app:44'))?.withdrawnAt).toBeInstanceOf(Date);
	expect(await db.select().from(newsReads)).toEqual([receipt]);
	expect(await db.select().from(newsPosts)).toContainEqual(
		expect.objectContaining({ ...manual, withdrawnAt: null })
	);
	expect(warn).not.toHaveBeenCalled();
});

it('requests consecutive pages from the fixed repository even with a foreign next link', async () => {
	const fetcher = vi.fn<typeof fetch>(async (url) => {
		if (url === web + first) return Response.json([]);
		if (url === app + first)
			return Response.json([release], {
				headers: {
					Link: '<https://other.invalid/>; rel="next"'
				}
			});
		return Response.json([{ ...release, id: 43 }]);
	});
	await syncGitHubReleases(db, fetcher);
	expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
		web + first,
		app + first,
		app + '?per_page=100&page=2'
	]);
	for (const [, init] of fetcher.mock.calls) {
		expect(init?.redirect).toBe('error');
		expect(new Headers(init?.headers).has('Authorization')).toBe(false);
	}
	expect(await db.select().from(newsPosts)).toHaveLength(2);
	expect(warn).not.toHaveBeenCalled();
});

it.each([
	['rate limit', () => Response.json({}, { status: 403 })],
	['invalid JSON', () => new Response('[', { headers: { 'Content-Type': 'application/json' } })],
	['broken release', () => Response.json([{ ...release, draft: undefined }])],
	['duplicate ID', () => Response.json([release])],
	[
		'network error',
		() => {
			throw new Error('test');
		}
	]
] as const)(
	'leaves no partial changes on a second-page %s while importing the other source',
	async (_, fail) => {
		await syncGitHubReleases(db, async () => Response.json([release]));
		const original = await post('app:42');
		await syncGitHubReleases(db, async (url) => {
			if (url === web + first) return Response.json([{ ...release, body: 'New' }]);
			if (url === app + first)
				return Response.json(
					Array.from({ length: 100 }, (_, id) => ({ ...release, body: 'Incomplete', id: id + 1 }))
				);
			return fail();
		});
		expect(await post('app:42')).toEqual(original);
		expect((await post('web:42'))?.body).toBe('New');
		expect(await db.select().from(newsPosts)).toHaveLength(2);
		expect(warn).toHaveBeenCalledTimes(1);
	}
);

it('requires confirmation before hiding all posts of an unexpectedly empty source', async () => {
	await syncGitHubReleases(db, async () => Response.json([release]));
	await syncGitHubReleases(db, async (url) => {
		if (url === web + '/latest') return Response.json({ message: 'Not Found' }, { status: 404 });
		if (url === app + '/latest') return Response.json(release);
		return Response.json([]);
	});
	expect((await post('web:42'))?.withdrawnAt).toBeInstanceOf(Date);
	expect((await post('app:42'))?.withdrawnAt).toBeNull();
	expect(warn).toHaveBeenCalledTimes(1);
});
