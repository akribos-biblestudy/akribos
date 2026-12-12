<script lang="ts">
	import { enhance } from '$app/forms';
	import type { GuideAnswer } from '$lib/server/help/questions';
	let {
		form,
		aiAvailable
	}: {
		form?: { question?: string; answer?: GuideAnswer; message?: string } | null;
		aiAvailable: boolean;
	} = $props();
	const examples = [
		'Wie lese ich zwei Bibeln nebeneinander?',
		'Wie vergrößere ich die Schrift am Handy?',
		'Wie finde ich eine eigene Notiz?',
		'Wie öffne ich eine Wortstudie?'
	];
</script>

<section id="bedienhilfe" aria-labelledby="frage-titel" class="question-help">
	<h2 id="frage-titel">Was möchtest du in Akribos tun?</h2>
	<form method="POST" action="/help?/ask#bedienhilfe" use:enhance>
		<label for="frage">Deine Frage zur Bedienung</label>
		<div class="entry">
			<input
				name="question"
				id="frage"
				type="text"
				maxlength="500"
				required
				value={form?.question ?? ''}
			/>
			<button class="submit">Anleitung finden</button>
		</div>
		{#if aiAvailable}
			<label class="consent"
				><input type="checkbox" name="ai" value="cloudflare" />
				KI unterstützt die Auswahl bei unklarem Treffer. Meine Frage und öffentliche Anleitungen werden
				dazu an Cloudflare gesendet. Bitte keine privaten Angaben eingeben.
			</label>
		{/if}
		<div class="examples" aria-label="Beispielfragen">
			{#each examples as example (example)}
				<button name="example" value={example} formnovalidate>{example}</button>
			{/each}
		</div>
	</form>
	<div aria-live="polite">
		{#if form?.message}<p role="alert">{form.message}</p>{/if}
		{#if form?.answer}
			{@const answer = form.answer}
			<div class="answer">
				{#if answer.kind === 'guide'}
					<h3>{answer.title}</h3>
					{#if answer.prerequisite}<p>{answer.prerequisite}</p>{/if}
					<ol>
						{#each answer.steps as step (step)}<li>{step}</li>{/each}
					</ol>
				{:else if answer.kind === 'outOfScope'}
					<h3>Hier findest du Hilfe zur Bedienung von Akribos.</h3>
					<a href="/help#themen">Hilfethemen ansehen</a>
				{:else}
					<h3>Dazu habe ich keine eindeutige Anleitung gefunden.</h3>
					{#if answer.links.length}<p>Meinst du eine dieser Aufgaben?</p>{/if}
				{/if}
				{#if answer.links.length}
					<ul aria-label="Weiterführende Anleitungen">
						{#each answer.links as link (link.href)}<li>
								<a href={link.href}>{link.title}</a>
							</li>{/each}
					</ul>
				{/if}
				{#if answer.kind !== 'guide'}
					<form method="POST" action="/help?/ask#bedienhilfe" use:enhance>
						<input type="hidden" name="question" value={form.question} />
						<button class="study" name="task" value="bibelfrage"
							>Eine biblische Frage mit den Werkzeugen untersuchen</button
						>
					</form>
				{/if}
			</div>
		{/if}
	</div>
</section>

<style>
	.question-help {
		margin: 0 0 3rem;
		padding: 1.5rem;
		border: 1px solid var(--line);
		border-radius: 0.65rem;
		background: var(--surface-raised);
		scroll-margin-top: 6rem;
	}
	h2 {
		margin: 0 0 1rem;
		font-size: 1.4rem;
		font-weight: 650;
	}
	h3 {
		font-weight: 650;
	}
	label {
		display: block;
		margin-bottom: 0.35rem;
	}
	.entry,
	.consent {
		margin-block: 0.8rem;
	}
	.consent input {
		margin-inline-end: 0.3rem;
	}
	.examples {
		display: flex;
		flex-wrap: wrap;
		gap: 0.55rem;
	}
	input {
		flex: 1 1 17rem;
		min-width: 0;
		padding: 0.55rem 0.75rem;
		background: var(--surface);
		border: 1px solid var(--line);
		border-radius: 0.4rem;
	}
	.submit {
		padding: 0.5rem 1rem;
		border-radius: 0.4rem;
		background: var(--color-accent-700);
		color: white;
		font-weight: 600;
	}
	.consent {
		margin-block: 0.8rem;
	}
	.consent input {
		margin-inline-end: 0.3rem;
	}
	.examples {
		margin-top: 0.65rem;
	}
	.examples button,
	.study,
	a {
		color: var(--color-accent-700);
		text-decoration: underline;
		text-underline-offset: 0.2em;
		text-align: start;
	}
	.examples button {
		font-size: 0.85rem;
		padding: 0.35rem 0.25rem;
	}
	.answer {
		border-top: 1px solid var(--line);
		padding-top: 1rem;
		margin-top: 1rem;
		max-width: 55rem;
	}
	.answer ol {
		padding-inline-start: 1.4rem;
		list-style: decimal;
	}
	.answer ol,
	.answer ul,
	.answer p,
	.study {
		margin-block: 0.6rem;
	}
	li + li {
		margin-top: 0.25rem;
	}
</style>
