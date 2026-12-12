import { error } from '@sveltejs/kit';
import { getDb } from '$lib/server/db';
import { publicBlog } from '$lib/server/blogs/repository';
export async function load({ params, setHeaders }) {
	setHeaders({ 'cache-control': 'private, no-store' });
	const blog = await publicBlog(getDb(), params.blog);
	if (!blog) error(404, 'Blog nicht gefunden.');
	return { blog };
}
