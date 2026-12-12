<script lang="ts">
	import { enhance } from '$app/forms';
	import { untrack } from 'svelte';
	import Button from '$lib/components/Button.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import NewsletterPreview from './NewsletterPreview.svelte';

	let { data, form } = $props();
	let title = $state(untrack(() => form?.title ?? ''));
	let body = $state(untrack(() => form?.body ?? ''));
	let publishing = $state(false);
</script>

<svelte:head><title>Neuigkeiten verwalten · Akribos</title></svelte:head>

<main class="news">
	<h1>Neuigkeiten verwalten</h1>
	{#if form?.error}<p role="alert" class="my-3 text-red-700 dark:text-red-300">{form.error}</p>{/if}
	{#if form?.message}<p role="status" class="my-3 text-accent-700 dark:text-accent-300">
			{form.message}
		</p>{/if}
	<div class="composer">
		<form
			method="POST"
			action="?/publish"
			use:enhance={() => {
				publishing = true;
				return async ({ update, result }) => {
					try {
						await update();
						if (result.type === 'success') {
							title = '';
							body = '';
						}
					} finally {
						publishing = false;
					}
				};
			}}
		>
			<h2>Neuer Beitrag</h2>
			<p class="muted">
				Hinweise wie neue Videos erscheinen direkt in Web und App. Danach kannst du sie auch als
				Newsletter senden.
			</p>
			<input type="hidden" name="id" value={data.submissionId} />
			<label
				>Titel<input
					name="title"
					bind:value={title}
					required
					maxlength="150"
					readonly={publishing}
					placeholder="Zum Beispiel „Neue Videos zum Bibelstudium“"
				/></label
			>
			<label
				>Beitrag<textarea
					name="body"
					bind:value={body}
					required
					maxlength="12000"
					rows="9"
					readonly={publishing}
					placeholder="Schreibe hier deinen Hinweis. Links mit https:// werden in der E-Mail anklickbar."
				></textarea></label
			>
			<noscript
				><button type="submit" class="rounded-md border px-3 py-2" formaction="?/preview#entwurf"
					>E-Mail-Vorschau aktualisieren</button
				></noscript
			>
			<Button variant="primary" disabled={publishing} class="min-h-11 whitespace-normal"
				>In Web und App veröffentlichen</Button
			>
		</form>
		<div id="entwurf">
			<NewsletterPreview {title} {body} settings={data.newsletter} />
		</div>
	</div>

	<h2>Veröffentlichte Beiträge</h2>
	<p class="muted">
		{data.subscribers === 1
			? 'Ein aktives Konto hat den Newsletter abonniert.'
			: data.subscribers + ' aktive Konten haben den Newsletter abonniert.'}
	</p>
	{#if !data.mailAvailable}<p class="muted">
			Für den E-Mail-Versand muss Brevo eingerichtet sein.
		</p>{/if}
	{#if !data.posts.length}<p class="muted my-4">
			Hier erscheinen deine veröffentlichten Beiträge mit der Vorschau für den Versand.
		</p>{/if}
	{#each data.posts as post, index (post.id)}
		<article>
			<h3>{post.title}</h3>
			<details>
				<summary>Beitrag anzeigen</summary>
				<p class="mt-2 whitespace-pre-wrap">{post.body}</p>
			</details>
			<details
				class="review"
				open={index === 0 && !post.queued && data.mailAvailable && data.subscribers > 0}
			>
				<summary
					><Icon name="chevron-down" class="size-4" />{post.queued
						? 'E-Mail-Vorschau'
						: 'E-Mail-Vorschau und Versand'}</summary
				>
				<NewsletterPreview title={post.title} body={post.body} settings={data.newsletter} />
				{#if !post.queued && data.mailAvailable && data.subscribers > 0}
					<form method="POST" action="?/send" use:enhance class="send">
						<input type="hidden" name="id" value={post.id} />
						<label
							><input type="checkbox" name="confirm" value="yes" required />Diesen Beitrag allen
							Abonnenten per E-Mail senden</label
						>
						<Button variant="primary">Versand starten</Button>
					</form>
				{/if}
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
						<Button class="mt-2">Abgelehnte Nachrichten erneut senden</Button>
					</form>
				{/if}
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
</main>

<style>
	.news {
		--preview-muted: var(--color-stone-600);
		--preview-accent: var(--color-accent-700);
		container-type: inline-size;
		max-width: 84rem;
		padding-bottom: 3rem;
	}
	:global(.dark) .news {
		--preview-muted: var(--color-stone-300);
		--preview-accent: var(--color-accent-300);
	}
	h1,
	h2 {
		font: 600 1.65rem/1.2 var(--font-serif);
	}
	h1 {
		font-size: clamp(1.95rem, 3vw, 2.4rem);
	}
	h3 {
		font-weight: 650;
		font-size: 1.04rem;
	}
	.muted {
		margin: 0.5rem 0;
		color: var(--preview-muted);
		font-size: 0.875rem;
		line-height: 1.5;
	}
	.composer {
		display: grid;
		grid-template-columns: minmax(0, 0.8fr) minmax(32rem, 1.3fr);
		gap: clamp(1.2rem, 2.5vw, 2.5rem);
		margin: 1.5rem 0 2.2rem;
		align-items: start;
	}
	.composer > form {
		min-width: 0;
	}
	.composer label {
		display: block;
		font-size: 0.88rem;
		font-weight: 600;
		margin: 1.15rem 0 0.45rem;
	}
	.composer input,
	.composer textarea {
		display: block;
		width: 100%;
		margin-top: 0.4rem;
		padding: 0.65rem 0.8rem;
		border: 1px solid var(--color-stone-400);
		border-radius: 0.5rem;
		background: var(--surface-raised);
		font-size: 0.94rem;
		font-weight: 400;
	}
	.composer textarea {
		margin-bottom: 1.25rem;
		resize: vertical;
		min-height: 8rem;
	}
	#entwurf {
		scroll-margin-top: calc(var(--header-height) + 1rem);
		min-width: 0;
	}
	article {
		overflow-wrap: anywhere;
		border-top: 1px solid var(--line);
		padding: 1.2rem 0;
	}
	details {
		margin-top: 0.45rem;
	}
	summary {
		cursor: pointer;
		font-size: 0.88rem;
		width: fit-content;
	}
	.review {
		max-width: 48rem;
	}
	.review summary {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		font-weight: 600;
		color: var(--preview-accent);
		padding: 0.5rem 0;
		list-style: none;
	}
	.review summary::-webkit-details-marker {
		display: none;
	}
	.review:not([open]) summary :global(svg) {
		transform: rotate(-90deg);
	}
	.send {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 1rem;
		margin-top: 1rem;
	}
	.send label {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		font-size: 0.9rem;
	}
	.send input {
		flex: none;
		width: 1.1rem;
		height: 1.1rem;
		accent-color: var(--preview-accent);
	}
	@container (max-width: 55rem) {
		.composer {
			grid-template-columns: minmax(0, 1fr);
		}
		.composer input,
		.composer textarea {
			font-size: 1rem;
		}
		.composer textarea {
			max-height: 13rem;
		}
	}
</style>
