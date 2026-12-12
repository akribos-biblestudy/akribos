import { getDb } from '$lib/server/db';
import { blogArchive } from '$lib/server/blogs/repository';
export async function load({ params, url }) {
	return blogArchive(getDb(), params.blog, url.searchParams);
}
