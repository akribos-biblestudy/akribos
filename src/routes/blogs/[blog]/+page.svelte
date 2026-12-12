<script lang="ts">
	import Button from '$lib/components/Button.svelte';
	import { page } from '$app/state';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import { blogDate } from '$lib/blogs/display';
	let { data } = $props();
	function setFilter(key: string, value: string) {
		const params = new SvelteURLSearchParams(page.url.search);
		params.delete('page');
		params.set(key, value);
		return page.url.pathname + '?' + params;
	}
</script>

<main>
	<h1 class="mb-6 font-serif text-4xl font-semibold">{data.blog.name}</h1>
	<form
		method="GET"
		class="grid items-end gap-3 rounded-xl border border-stone-300 p-4 sm:grid-cols-2"
	>
		<label>Suchbegriff<input name="q" type="search" value={data.filters.q} /></label>
		<label>Schlagwort<input name="tag" value={data.filters.tag} /></label>
		<label>Veröffentlicht ab<input type="date" name="from" value={data.filters.from} /></label>
		<label>Veröffentlicht bis<input type="date" name="until" value={data.filters.until} /></label>
		<div class="flex gap-3">
			<Button variant="primary">Beiträge filtern</Button><Button href={'/blogs/' + data.blog.slug}
				>Zurücksetzen</Button
			>
		</div>
	</form>
	{#if data.invalid}<p class="mt-4" role="alert">Bitte prüfe den Datumsbereich.</p>{/if}
	{#each data.posts as post (post.slug)}
		<article class="space-y-2 border-b border-stone-300 py-6">
			<time class="text-sm" datetime={new Date(post.firstPublishedAt).toISOString()}
				>{blogDate.format(new Date(post.firstPublishedAt))}</time
			>
			<h2 class="font-serif text-2xl font-semibold">
				<a href={'/blogs/' + data.blog.slug + '/' + post.slug}>{post.title}</a>
			</h2>
			{#if post.excerpt}<p>{post.excerpt}</p>{/if}
			{#if post.tags.length}<ul class="flex flex-wrap gap-3 text-sm">
					{#each post.tags as tag (tag)}<li>
							<a class="underline" href={setFilter('tag', tag)}>{tag}</a>
						</li>{/each}
				</ul>{/if}
		</article>
	{:else}<p class="my-6">Keine Beiträge gefunden.</p>{/each}
	{#if data.pages > 1}<nav aria-label="Beitragsseiten" class="mt-4 flex gap-4">
			{#if data.page > 1}<a class="underline" href={setFilter('page', String(data.page - 1))}
					>Zurück</a
				>{/if}
			<span>Seite {data.page} von {data.pages}</span>
			{#if data.page < data.pages}<a
					class="underline"
					href={setFilter('page', String(data.page + 1))}>Weiter</a
				>{/if}
		</nav>{/if}
	<section id="impressum" class="mt-10">
		<h2 class="font-serif text-xl font-semibold">Blog-Impressum</h2>
		<p class="mt-2 whitespace-pre-line">{data.blog.operator}</p>
	</section>
</main>

<style>
	label {
		display: block;
		font-size: 0.875rem;
		font-weight: 600;
	}
	input {
		display: block;
		width: 100%;
		min-width: 0;
		margin-top: 0.25rem;
		padding: 0.45rem 0.6rem;
		border: 1px solid var(--color-stone-400);
		border-radius: 0.45rem;
		background: var(--surface-raised);
		font-weight: 400;
	}
</style>
