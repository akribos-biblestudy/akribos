import { randomUUID } from 'node:crypto';
import { and, eq, isNull, notInArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '../config.ts';
import type { Database } from '../db/client.ts';
import { newsPosts } from '../db/schema.ts';
import { logger } from '../logger.ts';

const repositories = { web: 'akribos', app: 'akribos-app' } as const;
type Source = keyof typeof repositories;

const releasePage = z
	.array(
		z.object({
			id: z.int().positive(),
			draft: z.boolean(),
			prerelease: z.boolean(),
			tag_name: z.string().trim().min(1).max(255),
			name: z.string().max(512).nullable(),
			body: z.string().max(131072).nullable(),
			published_at: z.iso.datetime().nullable()
		})
	)
	.max(100);

class FeedError extends Error {}

function github(source: Source, fetcher: typeof fetch) {
	const base = `https://api.github.com/repos/akribos-biblestudy/${repositories[source]}/releases`;
	const signal = AbortSignal.timeout(15_000);
	let remaining = 8 * 1024 * 1024;
	return async (suffix: string) => {
		const response = await fetcher(base + suffix, {
			headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Akribos' },
			redirect: 'error',
			signal
		});
		if (response.status !== 200 && !(suffix === '/latest' && response.status === 404)) {
			await response.body?.cancel();
			throw new FeedError(`HTTP ${response.status}`);
		}
		if (
			!response.body ||
			!/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? '')
		) {
			await response.body?.cancel();
			throw new FeedError('expected JSON');
		}
		// Cap the actual decompressed bytes, including chunked responses and all subsequent pages.
		const stream = response.body.pipeThrough(
			new TransformStream<Uint8Array, Uint8Array>({
				transform(chunk, controller) {
					remaining -= chunk.byteLength;
					if (remaining < 0) throw new FeedError('response too large');
					controller.enqueue(chunk);
				}
			})
		);
		const data: unknown = await new Response(stream).json();
		return { data, status: response.status, link: response.headers.get('link') };
	};
}

async function loadReleases(
	source: Source,
	get: ReturnType<typeof github>,
	includePrereleases: boolean
) {
	const seen = new Set<number>();
	const posts = [];
	for (let page = 1; page <= 10; page++) {
		const { data, link } = await get(`?per_page=100&page=${page}`);
		const releases = releasePage.parse(data);
		for (const release of releases) {
			if (seen.has(release.id)) throw new FeedError('duplicate release');
			seen.add(release.id);
			if (release.draft || (release.prerelease && !includePrereleases)) continue;
			if (!release.published_at) throw new FeedError('missing publication date');
			const tag = release.tag_name;
			const name = release.name?.trim();
			const title = `Akribos ${source === 'app' ? 'App' : 'Web'} ${tag}`;
			const extra =
				name && name !== tag && name !== `Akribos ${tag.replace(/^v/, '')}` && name !== title;
			posts.push({
				id: randomUUID(),
				releaseKey: `${source}:${release.id}`,
				releaseRepo: source,
				releaseTag: tag,
				title: extra ? `${title} – ${name}` : title,
				body: release.body ?? '',
				publishedAt: new Date(release.published_at)
			});
		}
		// Never follow a server-supplied URL. A full page without a Link still warrants another GET.
		if (releases.length < 100 && !/rel="next"/i.test(link ?? '')) return posts;
	}
	throw new FeedError('too many pages');
}

async function syncSource(db: Database, source: Source, fetcher: typeof fetch) {
	await db.transaction(async (tx) => {
		// Lock before fetching so a slower worker cannot overwrite a more recent snapshot.
		const [lock] = await tx.execute<{ acquired: boolean }>(
			sql`select pg_try_advisory_xact_lock(hashtextextended(${'news-releases:' + source}, 0)) as acquired`
		);
		if (!lock?.acquired) return;
		const get = github(source, fetcher);
		// Dev and production have separate databases. Never take the origin from a request.
		const includePrereleases = config().ORIGIN === 'https://dev.akribos.de';
		const posts = await loadReleases(source, get, includePrereleases);
		const active = and(eq(newsPosts.releaseRepo, source), isNull(newsPosts.withdrawnAt));
		if (!posts.length) {
			const [existing] = await tx
				.select({ id: newsPosts.id })
				.from(newsPosts)
				.where(active)
				.limit(1);
			if (!existing) return;
			// Confirm a surprising empty list. GitHub's /latest excludes prereleases.
			const latest = await get(includePrereleases ? '?per_page=1' : '/latest');
			const empty = includePrereleases
				? releasePage.parse(latest.data).length === 0
				: latest.status === 404 &&
					z.object({ message: z.literal('Not Found') }).safeParse(latest.data).success;
			if (!empty) throw new FeedError('unconfirmed empty feed');
		} else {
			await tx
				.insert(newsPosts)
				.values(posts)
				.onConflictDoUpdate({
					target: newsPosts.releaseKey,
					set: {
						title: sql`excluded.title`,
						body: sql`excluded.body`,
						releaseTag: sql`excluded.release_tag`,
						publishedAt: sql`excluded.published_at`,
						withdrawnAt: null
					},
					setWhere: sql`(${newsPosts.title}, ${newsPosts.body}, ${newsPosts.releaseTag},
					${newsPosts.publishedAt}, ${newsPosts.withdrawnAt}) is distinct from
					(excluded.title, excluded.body, excluded.release_tag, excluded.published_at, null)`
				});
		}
		await tx
			.update(newsPosts)
			.set({ withdrawnAt: new Date() })
			.where(
				and(
					active,
					notInArray(
						newsPosts.releaseKey,
						posts.map((post) => post.releaseKey)
					)
				)
			);
	});
}

export async function syncGitHubReleases(db: Database, fetcher: typeof fetch = fetch) {
	await Promise.all(
		(['web', 'app'] as const).map(async (source) => {
			try {
				await syncSource(db, source, fetcher);
			} catch (error) {
				// API and SQL exception messages can contain untrusted release content.
				const reason =
					error instanceof FeedError
						? error.message
						: error instanceof Error
							? error.name
							: 'unknown';
				logger.warn({ source, reason }, 'GitHub release sync failed');
			}
		})
	);
}
