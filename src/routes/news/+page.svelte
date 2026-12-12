<script lang="ts">
	import { enhance } from '$app/forms';
	import Button from '$lib/components/Button.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import NewsBody from './NewsBody.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const dates = new Intl.DateTimeFormat('de-DE', { dateStyle: 'long', timeZone: 'Europe/Berlin' });
	const shortDates = new Intl.DateTimeFormat('de-DE', {
		dateStyle: 'medium',
		timeZone: 'Europe/Berlin'
	});
	const unread = $derived(data.entries.filter((entry) => !entry.read));
	const action = $derived('?page=' + data.pageNumber + '&/');

	function releaseUrl(source: 'web' | 'app', tag: string) {
		const repo = source === 'web' ? 'akribos' : 'akribos-app';
		return (
			'https://github.com/akribos-biblestudy/' + repo + '/releases/tag/' + encodeURIComponent(tag)
		);
	}
</script>

<svelte:head>
	<title>Änderungshistorie · Akribos</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main>
	<div class="intro">
		<h1>Änderungshistorie</h1>
		<p>Was sich in Akribos im Web und in der App geändert hat.</p>
	</div>
	{#if form?.error}<p role="alert" class="mb-4 text-red-700 dark:text-red-300">{form.error}</p>{/if}
	<div class="columns">
		<section aria-label="Veröffentlichungen">
			{#if data.user}
				<div class="status">
					<div role="status">
						{#if unread.length}
							{unread.length} ungelesen auf dieser Seite
						{:else if data.unreadNews}
							<a href={'/news?entry=' + data.unreadNews.id + '#news-' + data.unreadNews.id}>
								Zum nächsten ungelesenen Beitrag <Icon name="arrow-right" class="size-4" />
							</a>
						{:else if data.entries.length}
							Alles gelesen
						{/if}
					</div>
					{#if unread.length}
						<form method="POST" action={action + 'readPage'} use:enhance>
							{#each unread as entry (entry.id)}
								<input type="hidden" name="id" value={entry.id} />
							{/each}
							<button><Icon name="check" class="size-4" />Seite als gelesen markieren</button>
						</form>
					{/if}
					<a class="jump" href="#newsletter">Newsletter</a>
				</div>
			{/if}
			{#each data.entries as entry (entry.id)}
				<article id={'news-' + entry.id} aria-labelledby={'title-' + entry.id}>
					<div class="meta">
						<span
							class="source"
							class:web={entry.releaseRepo === 'web'}
							class:app={entry.releaseRepo === 'app'}
						>
							{#if entry.releaseRepo === 'web'}
								<Icon name="globe" class="size-3.5" />Web
							{:else if entry.releaseRepo === 'app'}
								<svg
									width="14"
									height="14"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									aria-hidden="true"
								>
									<rect x="6" y="2" width="12" height="20" rx="3" /><path d="M10 18h4" />
								</svg>App
							{:else}
								<Icon name="info" class="size-3.5" />Hinweis
							{/if}
						</span>
						<time datetime={entry.publishedAt}>
							<span class="hidden sm:inline">{dates.format(new Date(entry.publishedAt))}</span>
							<span class="sm:hidden">{shortDates.format(new Date(entry.publishedAt))}</span>
						</time>
						{#if !entry.read}<span class="unread">Ungelesen</span>{/if}
					</div>
					<h2 id={'title-' + entry.id}>{entry.title}</h2>
					{#if entry.body.trim()}
						<NewsBody body={entry.body} markdown={!!entry.releaseRepo} />
					{/if}
					{#if (entry.releaseRepo && entry.releaseTag) || !entry.read}
						<div class="actions">
							{#if entry.releaseRepo && entry.releaseTag}
								<a
									href={releaseUrl(entry.releaseRepo, entry.releaseTag)}
									target="_blank"
									rel="noopener noreferrer"
								>
									Auf GitHub ansehen <Icon name="open-external" class="size-3.5" />
								</a>
							{/if}
							{#if !entry.read}
								<form method="POST" action={action + 'read'} use:enhance>
									<input type="hidden" name="id" value={entry.id} />
									<button><Icon name="check" class="size-4" />Als gelesen markieren</button>
								</form>
							{/if}
						</div>
					{/if}
				</article>
			{:else}
				<p class="empty">Hier erscheinen die nächsten Veröffentlichungen für Web und App.</p>
			{/each}
			{#if data.pageCount > 1}
				<nav aria-label="Weitere Veröffentlichungen">
					{#if data.pageNumber > 1}<a href={'/news?page=' + (data.pageNumber - 1)}
							><Icon name="chevron-left" class="size-4" />Neuere</a
						>{/if}
					<span>Seite {data.pageNumber} von {data.pageCount}</span>
					{#if data.pageNumber < data.pageCount}<a href={'/news?page=' + (data.pageNumber + 1)}
							>Ältere<Icon name="chevron-right" class="size-4" /></a
						>{/if}
				</nav>
			{/if}
		</section>
		<aside id="newsletter">
			<svg
				width="28"
				height="28"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="1.6"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
			>
				<rect x="2" y="4" width="20" height="16" rx="3" /><path d="m3 6 9 7 9-7" />
			</svg>
			<h2>Newsletter per E-Mail</h2>
			{#if data.user}
				<p role="status">
					{data.newsletterSubscribed
						? 'Du hast den Newsletter abonniert. Du kannst ihn hier jederzeit abbestellen.'
						: 'Erhalte ausgewählte Hinweise, etwa zu neuen Videos, an deine bestätigte E-Mail-Adresse. Du kannst dich jederzeit abmelden.'}
				</p>
				<form method="POST" action={action + 'subscription'} use:enhance>
					<input
						type="hidden"
						name="subscribed"
						value={data.newsletterSubscribed ? 'false' : 'true'}
					/>
					<Button variant={data.newsletterSubscribed ? 'secondary' : 'primary'} class="min-h-11">
						{data.newsletterSubscribed ? 'Newsletter abbestellen' : 'Newsletter abonnieren'}
					</Button>
				</form>
			{:else}
				<p>Melde dich an, um Hinweise zu neuen Videos zu lesen und den Newsletter zu abonnieren.</p>
				<Button href="/login?redirectTo=%2Fnews" class="min-h-11">Anmelden</Button>
			{/if}
		</aside>
	</div>
</main>

<style>
	main {
		--news-accent: var(--color-accent-800);
		--secondary: var(--color-stone-600);
		--web: #295e39;
		--app: #2e567d;
		--note: #865025;
		width: min(100%, 70rem);
		margin-inline: auto;
		padding: clamp(1.5rem, 4vw, 3rem) clamp(1rem, 3.5vw, 2rem) 4rem;
	}
	:global(.dark) main {
		--news-accent: var(--color-accent-300);
		--secondary: var(--color-stone-300);
		--web: #9bd5ab;
		--app: #a4cdfa;
		--note: #eec29d;
	}
	.intro {
		margin-bottom: 1.75rem;
	}
	h1,
	h2 {
		font-family: var(--font-serif);
		line-height: 1.15;
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	h1 {
		font-size: clamp(2rem, 4.2vw, 2.8rem);
	}
	.intro p {
		margin-top: 0.55rem;
		color: var(--secondary);
	}
	.columns {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 18rem;
		gap: 2rem;
		align-items: start;
	}
	.status,
	.actions,
	.meta,
	nav {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.85rem;
		color: var(--secondary);
		font-size: 0.84rem;
	}
	.status,
	.actions,
	nav {
		justify-content: space-between;
	}
	.status {
		margin-bottom: 0.55rem;
	}
	.jump {
		display: none;
	}
	button,
	a {
		align-items: center;
		gap: 0.35rem;
		min-height: 2.5rem;
		font-weight: 600;
		color: var(--news-accent);
	}
	button,
	a:not(.jump) {
		display: inline-flex;
	}
	button:hover,
	a:hover {
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	article,
	aside,
	.empty {
		background: var(--surface);
		border: 1px solid var(--line);
		border-radius: 1rem;
		padding: clamp(1rem, 3vw, 1.5rem);
		scroll-margin-top: calc(var(--header-height) + 1.25rem);
	}
	article:target {
		outline: 2px solid var(--news-accent);
	}
	article + article,
	nav {
		margin-top: 1.15rem;
	}
	.meta {
		gap: 0.45rem 0.8rem;
	}
	.source {
		--tone: var(--note);
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		background: color-mix(in srgb, var(--tone) 10%, transparent);
		color: var(--tone);
		border-radius: 0.5rem;
		padding: 0.22rem 0.6rem;
		font-weight: 650;
		font-size: 0.8rem;
	}
	.web {
		--tone: var(--web);
	}
	.app {
		--tone: var(--app);
	}
	.unread {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		margin-left: auto;
		font-size: 0.8rem;
		font-weight: 600;
	}
	.unread::before {
		content: '';
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
		background: #dc2626;
	}
	h2 {
		margin: 0.85rem 0 0.7rem;
		font-size: clamp(1.4rem, 3vw, 1.7rem);
	}
	.actions {
		margin: 1rem 0 -0.5rem;
		border-top: 1px solid var(--line);
		padding-top: 0.45rem;
	}
	.actions form {
		margin-left: auto;
	}
	.actions a {
		color: var(--secondary);
	}
	aside {
		background: color-mix(in srgb, var(--surface) 95%, var(--web));
	}
	aside > svg {
		color: var(--news-accent);
	}
	aside h2 {
		font-size: 1.35rem;
	}
	aside p {
		font-size: 0.9rem;
		color: var(--secondary);
		line-height: 1.6;
		margin-bottom: 1.25rem;
	}
	@media (max-width: 55rem) {
		.columns {
			grid-template-columns: minmax(0, 1fr);
			gap: 1.5rem;
		}
		.status {
			gap: 0 1rem;
		}
		.status div {
			width: 100%;
		}
		.jump {
			display: inline-flex;
		}
	}
	@media (max-width: 32rem) {
		.intro {
			margin-bottom: 1rem;
		}
		.meta {
			gap: 0.5rem;
			font-size: 0.78rem;
		}
		.unread {
			font-size: 0.74rem;
		}
		.actions form {
			margin-left: 0;
		}
	}
</style>
