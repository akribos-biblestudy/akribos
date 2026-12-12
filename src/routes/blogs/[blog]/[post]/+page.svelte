<script lang="ts">
	import BibleReferenceProse from '$lib/components/documents/BibleReferenceProse.svelte';
	import { blogDate } from '$lib/blogs/display';
	let { data } = $props();
</script>

<svelte:head
	><meta property="og:title" content={data.post.title} /><meta
		name="description"
		content={data.post.excerpt}
	/></svelte:head
>
<main>
	<a href={'/blogs/' + data.blog.slug} class="underline">{data.blog.name}</a>
	<article class="mt-6 space-y-4">
		<h1 class="font-serif text-4xl font-semibold">{data.post.title}</h1>
		<p class="text-sm">
			Veröffentlicht am {blogDate.format(new Date(data.post.firstPublishedAt))}
			{#if blogDate.format(new Date(data.post.firstPublishedAt)) !== blogDate.format(new Date(data.post.publishedAt))}
				· Aktualisiert am {blogDate.format(new Date(data.post.publishedAt))}{/if}
		</p>
		{#if data.post.excerpt}<p class="text-lg">{data.post.excerpt}</p>{/if}
		{#if data.post.tags.length}<ul class="flex flex-wrap gap-3 text-sm">
				{#each data.post.tags as tag (tag)}<li>
						<a
							class="underline"
							href={'/blogs/' + data.blog.slug + '?tag=' + encodeURIComponent(tag)}>{tag}</a
						>
					</li>{/each}
			</ul>{/if}
		<BibleReferenceProse
			html={data.post.bodyHtml}
			bibleId={data.previewBibleId}
			tooltipId="blog-reference-preview"
			class="prose-like"
		/>
	</article>
</main>
