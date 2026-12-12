<script lang="ts">
	let { version, unread }: { version: string; unread: boolean } = $props();

	const displayVersion = $derived(/^\d/.test(version) ? 'v' + version : version);
	const label = $derived(
		'Änderungshistorie öffnen, Version ' + version + (unread ? ', ungelesene Neuigkeiten' : '')
	);
</script>

<a href="/news" aria-label={label} title={label}>
	<span>{displayVersion}</span>
	{#if unread}<i aria-hidden="true"></i>{/if}
</a>

<style>
	/* The Reader's edge fade uses z-5. Stay above it but below splitters, menus and floating tools. */
	a {
		position: fixed;
		z-index: 6;
		bottom: env(safe-area-inset-bottom, 0px);
		right: max(0.75rem, env(safe-area-inset-right, 0px));
		display: flex;
		align-items: end;
		justify-content: center;
		min-width: 2.75rem;
		min-height: 2.25rem;
		padding: 0 0.25rem 0.25rem;
		border-radius: 0.5rem;
		color: var(--color-stone-600);
		font-size: 0.6875rem;
		font-variant-numeric: tabular-nums;
		line-height: 1.4;
	}
	span {
		max-width: min(8rem, 27vw);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		border-radius: 0.35rem;
		padding: 0.1rem 0.42rem;
		background: var(--surface);
		box-shadow: 0 0 0 1px var(--line);
	}
	i {
		position: absolute;
		right: 0;
		bottom: 1.05rem;
		width: 0.55rem;
		height: 0.55rem;
		border-radius: 50%;
		background: #dc2626;
		box-shadow: 0 0 0 2px var(--surface);
	}
	a:hover span,
	a:focus-visible span {
		color: var(--color-accent-800);
		text-decoration: underline;
	}
	:global(.dark) a {
		color: var(--color-stone-300);
	}
	:global(.dark) a:hover span,
	:global(.dark) a:focus-visible span {
		color: var(--color-accent-200);
	}
	:global(.reading-preferences:has(.document-editor:focus-within)) a {
		display: none;
	}
	@media print {
		a {
			display: none;
		}
	}
</style>
