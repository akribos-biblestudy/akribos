<script lang="ts">
	import { enhance } from '$app/forms';
	let { data, form } = $props();
</script>

<svelte:head><title>Neuigkeiten verwalten · Akribos</title></svelte:head>
<h1 class="text-2xl font-semibold">Neuigkeiten verwalten</h1>
{#if form?.error}<p role="alert" class="my-3 text-red-700">{form.error}</p>{/if}
{#if form?.message}<p role="status" class="my-3 text-accent-700 dark:text-accent-300">
		{form.message}
	</p>{/if}
<form class="my-5 grid max-w-2xl gap-3" method="POST" action="?/publish" use:enhance>
	<h2 class="text-lg font-semibold">Beitrag für Web und App</h2>
	<input type="hidden" name="id" value={data.submissionId} />
	<label
		>Titel<input
			name="title"
			value={form?.title ?? ''}
			required
			maxlength="150"
			class="mt-1 block w-full rounded-md border p-2"
		/></label
	>
	<label
		>Beitrag<textarea
			name="body"
			value={form?.body ?? ''}
			required
			maxlength="12000"
			rows="5"
			class="mt-1 block w-full rounded-md border p-2"></textarea></label
	>
	<button class="w-fit rounded-md bg-accent-700 px-4 py-2 font-semibold text-white"
		>In Web und App veröffentlichen</button
	>
</form>
<h2 class="mt-8 text-xl font-semibold">Veröffentlichte Beiträge</h2>
<p class="my-2 text-sm">
	Aktuell haben {data.subscribers} bestätigte, aktive Konten den Newsletter abonniert.
</p>
{#if !data.mailAvailable}<p class="my-2 text-sm">
		Für den E-Mail-Versand muss Brevo eingerichtet sein.
	</p>{/if}
{#each data.posts as post (post.id)}
	<article class="border-t border-stone-300 py-4 dark:border-stone-700">
		<h3 class="font-semibold">{post.title}</h3>
		<details class="mt-1">
			<summary class="cursor-pointer">Beitrag anzeigen</summary>
			<p class="mt-2 whitespace-pre-wrap">{post.body}</p>
		</details>
		{#if post.queued}
			<p class="mt-3 text-sm">
				Wartend oder in Bearbeitung: {post.pending} · Angenommen: {post.sent} · Übersprungen: {post.skipped}
				· Abgelehnt: {post.failed} · Zustellung ungeklärt: {post.uncertain}
			</p>
			{#if post.uncertain}<p class="mt-1 text-sm">
					Bei ungeklärter Zustellung bitte das Versandprotokoll des Maildienstes prüfen.
				</p>{/if}
			{#if post.failed && data.mailAvailable}
				<form method="POST" action="?/retry" use:enhance>
					<input type="hidden" name="id" value={post.id} />
					<button class="mt-2 rounded-md border px-3 py-2"
						>Abgelehnte Nachrichten erneut senden</button
					>
				</form>
			{/if}
		{:else if data.mailAvailable && data.subscribers > 0}
			<form
				method="POST"
				action="?/send"
				use:enhance
				class="mt-3 flex flex-wrap items-center gap-3 text-sm"
			>
				<input type="hidden" name="id" value={post.id} />
				<label class="flex items-center gap-2"
					><input type="checkbox" name="confirm" value="yes" required />Diesen Beitrag allen
					Abonnenten per E-Mail senden</label
				>
				<button class="rounded-md border px-3 py-2 font-semibold">Versand starten</button>
			</form>
		{/if}
	</article>
{/each}
{#if data.pageCount > 1}
	<nav aria-label="Weitere Beiträge" class="flex gap-4">
		{#if data.pageNumber > 1}<a href={'/admin/news?page=' + (data.pageNumber - 1)}>Zurück</a>{/if}
		<span>Seite {data.pageNumber} von {data.pageCount}</span>
		{#if data.pageNumber < data.pageCount}<a href={'/admin/news?page=' + (data.pageNumber + 1)}
				>Weiter</a
			>{/if}
	</nav>
{/if}
