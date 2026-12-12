<script lang="ts">
	import Button from '$lib/components/Button.svelte';
	import Card from '$lib/components/Card.svelte';
	import { blogStatus } from '$lib/blogs/display';
	let { data, form } = $props();
</script>

<main class="mx-auto max-w-4xl space-y-5">
	<h1 class="font-serif text-3xl font-semibold">Persönliche Blogs</h1>
	{#if form?.error}<p role="alert">{form.error}</p>{:else if form?.saved}<p role="status">
			Entscheidung gespeichert.
		</p>{/if}
	{#each data.blogs as blog (blog.userId)}
		<Card title={blog.name} description={'/blogs/' + blog.slug + ' · ' + blogStatus[blog.status]}>
			<p class="mb-4 whitespace-pre-line">{blog.operator}</p>
			<form method="POST" action="?/moderate" class="flex flex-wrap gap-3">
				<input name="id" value={blog.userId} type="hidden" />
				<input name="revision" value={blog.revision} type="hidden" />
				{#if blog.status !== 'approved'}<button
						class="rounded-lg bg-accent-700 px-3 py-2 text-white"
						name="status"
						value="approved">Blog freigeben</button
					>{/if}
				{#if blog.status !== 'suspended'}<button
						class="rounded-lg border px-3 py-2"
						name="status"
						value="suspended">Blog sperren</button
					>{/if}
				{#if blog.status === 'approved'}<Button href={'/blogs/' + blog.slug}>Blog öffnen</Button
					>{/if}
			</form>
		</Card>
	{:else}<p>Es liegen keine Blogs zur Prüfung vor.</p>{/each}
</main>
