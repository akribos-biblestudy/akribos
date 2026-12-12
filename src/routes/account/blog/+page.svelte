<script lang="ts">
	import Button from '$lib/components/Button.svelte';
	import Card from '$lib/components/Card.svelte';
	import { blogStatus, blogError } from '$lib/blogs/display';
	let { data, form } = $props();
</script>

<main class="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
	<a href="/notes" class="text-sm underline">Zur Notizbibliothek</a>
	<h1 class="font-serif text-3xl font-semibold">Mein Blog</h1>
	{#if form?.reason}<p role="alert">{blogError[form.reason]}</p>
	{:else if form?.saved}<p role="status">Blogeinstellungen gespeichert.</p>
	{:else if form?.published}<p role="status">Der Beitrag ist im Blog veröffentlicht.</p>
	{:else if form?.withdrawn}<p role="status">Der Beitrag wurde aus dem Blog entfernt.</p>{/if}
	<Card title="Blog und Impressum">
		{#if data.blog}<p class="mb-4">
				{blogStatus[data.blog.status]}
				{#if data.blog.status === 'approved'}
					· <a class="underline" href={'/blogs/' + data.blog.slug}>Blog öffnen</a>{/if}
			</p>{/if}
		<form method="POST" action="?/save" class="space-y-4">
			<input name="revision" type="hidden" value={data.blog?.revision ?? 0} />
			<label
				>Blogname<input name="name" required maxlength="100" value={data.blog?.name ?? ''} /></label
			>
			<label
				>Öffentliche Adresse unter /blogs/<input
					name="slug"
					required
					readonly={!!data.blog}
					maxlength="64"
					pattern="[a-z0-9]+(-[a-z0-9]+)*"
					value={data.blog?.slug ?? ''}
				/></label
			>
			<p class="text-sm">
				Die Adresse wird beim Anlegen festgelegt und bleibt für geteilte Links bestehen.
			</p>
			<label
				>Öffentliche Betreiberangaben<textarea
					name="operator"
					required
					rows="5"
					maxlength="4000"
					value={data.blog?.operator ?? ''}></textarea></label
			>
			<p class="text-sm">
				Gib Name, Anschrift, Kontakt und gegebenenfalls weitere für deinen Blog erforderliche
				Angaben an. Diese erscheinen im Blog-Impressum. Änderungen an Name oder Impressum benötigen
				eine erneute Freigabe.
			</p>
			<label
				><input type="checkbox" name="confirm" value="yes" required /> Blogname und Betreiberangaben sollen
				nach der Prüfung öffentlich sichtbar sein.</label
			>
			<Button variant="primary">Einstellungen speichern</Button>
		</form>
	</Card>
	{#if data.blog}
		<Card
			title="Beiträge"
			description="Erteile einer Notiz im Editor zuerst eine Freigabe per Link. Hier entscheidest du einzeln, welche dieser Fassungen im Blog erscheint."
		>
			{#each data.shares as share (share.id)}
				<article class="space-y-3 border-b border-stone-300 py-4 last:border-b-0">
					<h3 class="font-serif text-xl font-semibold">{share.title}</h3>
					<a
						class="underline"
						href={'/notes/published/' + share.sourceSlug}
						target="_blank"
						rel="noreferrer">Fassung vor Veröffentlichung lesen</a
					>
					{#if share.postSlug && data.blog.status === 'approved'}
						· <a class="underline" href={'/blogs/' + data.blog.slug + '/' + share.postSlug}
							>Blogbeitrag öffnen</a
						>{/if}
					{#if data.blog.status === 'approved'}
						<form method="POST" action="?/publish" class="space-y-3">
							<input type="hidden" name="documentId" value={share.id} />
							<input type="hidden" name="revision" value={data.blog.revision} />
							<input
								type="hidden"
								name="sourceDate"
								value={new Date(share.sourceDate).toISOString()}
							/>
							<label
								>Adresse des Beitrags<input
									name="slug"
									required
									maxlength="160"
									readonly={!!share.postSlug}
									pattern="[a-z0-9]+(-[a-z0-9]+)*"
									value={share.postSlug ?? share.suggestedSlug}
								/></label
							>
							<label
								>Öffentliche Schlagwörter (durch Komma trennen)<input
									name="tags"
									maxlength="1620"
									value={share.tags?.join(', ') ?? ''}
								/></label
							>
							<label
								><input type="checkbox" name="confirm" required value="yes" /> Diese Fassung mit den angegebenen
								Schlagwörtern öffentlich im Blog anzeigen.</label
							>
							<Button variant="primary"
								>{share.postSlug ? 'Blogfassung aktualisieren' : 'Im Blog veröffentlichen'}</Button
							>
						</form>
					{/if}
					{#if share.postSlug}<form method="POST" action="?/withdraw">
							<input type="hidden" name="documentId" value={share.id} />
							<input type="hidden" name="revision" value={data.blog.revision} />
							<Button variant="danger">Aus dem Blog entfernen</Button>
						</form>{/if}
				</article>
			{:else}<p>Du hast noch keine Notiz per Link freigegeben.</p>{/each}
		</Card>
	{/if}
</main>

<style>
	label {
		display: block;
		font-size: 0.925rem;
		font-weight: 600;
	}
	input:not([type='hidden'], [type='checkbox']),
	textarea {
		display: block;
		width: 100%;
		margin-top: 0.25rem;
		padding: 0.5rem 0.75rem;
		border: 1px solid var(--color-stone-400);
		border-radius: 0.5rem;
		background: var(--surface-raised);
		font-weight: 400;
	}
	input[readonly] {
		opacity: 0.75;
	}
</style>
