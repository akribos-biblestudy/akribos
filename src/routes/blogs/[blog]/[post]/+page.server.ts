import { error } from '@sveltejs/kit';
import { getDb } from '$lib/server/db';
import { publicPost } from '$lib/server/blogs/repository';
export async function load({ params }) {
	const post = await publicPost(getDb(), params.blog, params.post);
	if (!post) error(404, 'Beitrag nicht gefunden.');
	return { post };
}
