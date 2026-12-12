<script lang="ts">
	import { onMount } from 'svelte';
	import Icon from '$lib/components/Icon.svelte';
	import { newsletterMail } from '$lib/mail/newsletter';

	let {
		title,
		body,
		settings
	}: {
		title: string;
		body: string;
		settings: { origin: string; sender: { email: string; name: string } };
	} = $props();

	const modes = ['Desktop', 'Mobil', 'Klartext'] as const;
	let mode = $state<(typeof modes)[number]>('Desktop');
	let dialog: HTMLDialogElement;
	let interactive = $state(false);
	let expandedView = $state(false);
	function openDialog() {
		expandedView = true;
		dialog.showModal();
	}
	onMount(() => {
		if (window.matchMedia('(max-width: 640px)').matches) mode = 'Mobil';
		interactive = true;
	});
	const mail = $derived(
		newsletterMail(
			title.trim() || 'Titel deines Beitrags',
			body.trim() || 'Hier siehst du deinen Beitrag, während du ihn schreibst.',
			settings.origin
		)
	);
</script>

{#snippet preview(expanded: boolean)}
	<div class="preview" class:expanded>
		<div class="toolbar">
			<h3>E-Mail-Vorschau</h3>
			{#if interactive}
				<div class="modes" role="group" aria-label="Ansicht der E-Mail">
					{#each modes as label (label)}
						<button type="button" aria-pressed={mode === label} onclick={() => (mode = label)}
							>{label}</button
						>
					{/each}
				</div>
				<button
					class="icon-button"
					type="button"
					aria-label={expanded ? 'Vorschau schließen' : 'Vorschau vergrößern'}
					title={expanded ? 'Vorschau schließen' : 'Vorschau vergrößern'}
					onclick={() => (expanded ? dialog.close() : openDialog())}
				>
					<Icon name={expanded ? 'x' : 'maximize'} class="size-4.5" />
				</button>
			{/if}
		</div>
		<dl>
			<dt>Von</dt>
			<dd>{settings.sender.name} &lt;{settings.sender.email}&gt;</dd>
			<dt>Betreff</dt>
			<dd class="font-semibold">{mail.subject}</dd>
		</dl>
		<div class="canvas">
			{#if mode === 'Klartext'}
				<pre>{mail.text}</pre>
			{:else}
				<iframe
					title="E-Mail-Vorschau"
					sandbox=""
					loading="lazy"
					class:interactive
					referrerpolicy="no-referrer"
					class:mobile={mode === 'Mobil'}
					srcdoc={mail.html}
				></iframe>
			{/if}
		</div>
		<p class="hint">Der persönliche Abmeldelink wird beim Versand eingesetzt.</p>
	</div>
{/snippet}

{@render preview(false)}
<dialog
	bind:this={dialog}
	onclose={() => (expandedView = false)}
	aria-label="Vergrößerte E-Mail-Vorschau"
>
	{#if expandedView}{@render preview(true)}{/if}
</dialog>

<style>
	.preview {
		container-type: inline-size;
		border: 1px solid var(--line);
		background: var(--surface-raised);
		border-radius: 0.9rem;
		overflow: hidden;
		min-width: 0;
	}
	.toolbar,
	.modes {
		display: flex;
		align-items: center;
	}
	.toolbar {
		flex-wrap: wrap;
		gap: 0.45rem;
		padding: 0.65rem 0.85rem;
		border-bottom: 1px solid var(--line);
	}
	h3 {
		font-weight: 650;
		font-size: 0.95rem;
		margin-right: auto;
	}
	.modes {
		background: var(--paper-deep);
		padding: 0.2rem;
		border-radius: 0.5rem;
	}
	.modes button {
		color: var(--preview-muted);
		font-weight: 500;
		min-height: 1.9rem;
		font-size: 0.78rem;
		padding: 0.24rem 0.6rem;
		border-radius: 0.38rem;
	}
	.modes button[aria-pressed='true'] {
		background: var(--surface-raised);
		color: var(--preview-accent);
		font-weight: 650;
		box-shadow: 0 1px 4px #0001;
	}
	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0.22rem 0.9rem;
		font-size: 0.83rem;
		padding: 0.8rem 1rem;
	}
	dt,
	.hint {
		color: var(--preview-muted);
	}
	dd {
		overflow-wrap: anywhere;
		min-width: 0;
	}
	.canvas {
		overflow: auto;
		background: var(--paper-deep);
		border-block: 1px solid var(--line);
	}
	iframe,
	pre {
		display: block;
		width: 100%;
		margin-inline: auto;
		height: clamp(26rem, 55dvh, 36rem);
		border: 0;
	}
	iframe {
		background: white;
		color-scheme: light;
	}
	iframe.mobile {
		max-width: 375px;
	}
	iframe.interactive:not(.mobile) {
		min-width: 510px;
	}
	pre {
		margin: 0;
		padding: 1.1rem;
		overflow: auto;
		background: var(--surface-raised);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		font-size: 0.83rem;
		line-height: 1.6;
	}
	.hint {
		font-size: 0.77rem;
		line-height: 1.45;
		padding: 0.65rem 1rem;
	}
	dialog {
		margin: auto;
		max-height: 94dvh;
		width: min(56rem, 96vw);
		max-width: 96vw;
		color: inherit;
		background: var(--surface-raised);
		border-radius: 1rem;
	}
	dialog::backdrop {
		background: #0e1a15a6;
	}
	.expanded iframe,
	.expanded pre {
		height: clamp(16rem, calc(92dvh - 13rem), 60rem);
	}
	@container (max-width: 29rem) {
		.modes {
			order: 1;
			flex: 0 0 100%;
		}
		.modes button {
			flex: 1;
		}
		.toolbar {
			gap: 0.22rem;
		}
		dl {
			column-gap: 0.6rem;
		}
	}
</style>
