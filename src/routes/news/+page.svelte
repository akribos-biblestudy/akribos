<script lang="ts">
	import { enhance } from '$app/forms';
	let { data, form } = $props();
</script>

<svelte:head
	><title>Neuigkeiten · Akribos</title><meta name="robots" content="noindex" /></svelte:head
>
<main class="mx-auto w-full max-w-3xl px-4 py-8">
	<h1 class="text-3xl font-semibold">Neuigkeiten</h1>
	<p class="mt-2 text-stone-600 dark:text-stone-400">Neue Funktionen und Hinweise zu Akribos.</p>
	{#if form?.error}<p role="alert" class="mt-3 text-red-700">{form.error}</p>{/if}
	<section class="my-6 rounded-xl border border-stone-300 p-4 dark:border-stone-700">
		<h2 class="text-lg font-semibold">Newsletter per E-Mail</h2>
		<p class="my-2 text-sm">
			{data.newsletterSubscribed
				? 'Du hast den Newsletter abonniert.'
				: 'Wenn du möchtest, senden wir dir ausgewählte Neuigkeiten an deine bestätigte E-Mail-Adresse. Du kannst dich jederzeit wieder abmelden.'}
		</p>
		<form method="POST" action={'?page=' + data.pageNumber + '&/subscription'} use:enhance>
			<input type="hidden" name="subscribed" value={data.newsletterSubscribed ? 'false' : 'true'} />
			<button
				class="min-h-10 rounded-lg border border-accent-600 px-3 text-sm font-semibold text-accent-700 dark:text-accent-300"
				>{data.newsletterSubscribed ? 'Newsletter abbestellen' : 'Newsletter abonnieren'}</button
			>
		</form>
	</section>
	{#each data.entries as entry (entry.id)}
		<article
			id={'news-' + entry.id}
			class="scroll-mt-24 border-t border-stone-200 py-5 dark:border-stone-700"
		>
			<p class="text-sm text-stone-600 dark:text-stone-400">
				<time datetime={entry.publishedAt}
					>{new Date(entry.publishedAt).toLocaleDateString('de-DE', {
						timeZone: 'Europe/Berlin'
					})}</time
				>
				{#if !entry.read}
					· Ungelesen{/if}
			</p>
			<h2 class="mt-1 text-xl font-semibold">{entry.title}</h2>
			<p class="mt-2 leading-relaxed whitespace-pre-wrap">{entry.body}</p>
			{#if !entry.read}
				<form method="POST" action={'?page=' + data.pageNumber + '&/read'} use:enhance>
					<input type="hidden" name="id" value={entry.id} />
					<button
						class="mt-2 min-h-10 text-sm font-semibold text-accent-700 hover:underline dark:text-accent-300"
						>Als gelesen markieren</button
					>
				</form>
			{/if}
		</article>
	{:else}<p>Es gibt noch keine Beiträge.</p>{/each}
	{#if data.pageCount > 1}
		<nav aria-label="Weitere Neuigkeiten" class="mt-4 flex items-center justify-between gap-4">
			{#if data.pageNumber > 1}<a href={'/news?page=' + (data.pageNumber - 1)}>Neuere Beiträge</a
				>{/if}
			<span>Seite {data.pageNumber} von {data.pageCount}</span>
			{#if data.pageNumber < data.pageCount}<a href={'/news?page=' + (data.pageNumber + 1)}
					>Ältere Beiträge</a
				>{/if}
		</nav>
	{/if}
</main>
