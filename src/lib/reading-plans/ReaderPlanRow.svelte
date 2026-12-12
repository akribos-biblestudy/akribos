<script lang="ts">
	import Icon from '$lib/components/Icon.svelte';
	import type { VerseRef } from '$lib/bible/reference';
	import { planLibrary } from './library';
	import { chapters, indexOfChapter, portions, rangeLabel, runningPlan } from './model';
	let {
		owner,
		reference,
		open,
		href
	}: {
		owner: string | null;
		reference: VerseRef;
		open: (r: VerseRef) => Promise<boolean>;
		href: (r: VerseRef) => string;
	} = $props();
	const library = $derived(planLibrary(owner));
	const plan = $derived(runningPlan($library.plans, $library.active));
	const sessions = $derived(plan ? portions(plan) : []);
	const index = $derived(
		plan && plan.done.includes(plan.selected)
			? sessions.findIndex((_, i) => !plan.done.includes(i))
			: (plan?.selected ?? 0)
	);
	const section = $derived(sessions[index]);
	const position = $derived(indexOfChapter(reference.book, reference.chapter));
	const here = $derived(section && position >= section.first && position <= section.last);
	let opening = $state(false);

	async function navigate(event: MouseEvent, target: VerseRef) {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
			return;
		event.preventDefault();
		if (opening) return;
		opening = true;
		try {
			await open(target);
		} finally {
			opening = false;
		}
	}
</script>

{#if plan && section && plan.done.length < sessions.length}
	<div class="plan-row" data-testid="reading-plan-row">
		<Icon name="book-open" class="size-4 shrink-0 text-accent-700" />
		<a
			class="plan-label"
			href="/leseplaene"
			onclick={() => library.select(plan.id)}
			title="Leseplan öffnen">{plan.name}</a
		>
		<span class="range">Lesetag {index + 1} · {rangeLabel(section.first, section.last)}</span>
		{#if here}
			<button class="action" type="button" onclick={() => library.mark(plan.id, index)}
				><Icon name="check" class="size-3.5" /> Gelesen</button
			>
		{:else}
			{@const start = chapters[section.first]!}
			<a class="action" aria-busy={opening} href={href(start)} onclick={(e) => navigate(e, start)}
				>Zum Abschnitt <Icon name="arrow-right" class="size-3.5" /></a
			>
		{/if}
	</div>
{/if}

<style>
	.plan-row {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		flex-wrap: wrap;
		font-size: 0.78rem;
		padding: 0.3rem 0.8rem;
		min-height: 2rem;
		border-bottom: 1px solid var(--color-stone-200);
		background: var(--surface-raised);
	}
	.plan-label {
		max-width: 13rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		font-weight: 650;
	}
	.plan-label:hover {
		text-decoration: underline;
	}
	.range {
		color: var(--color-stone-500);
		flex: 1;
	}
	.action {
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		font-weight: 650;
		color: var(--color-accent-700);
		min-height: 1.75rem;
	}
	.action[aria-busy='true'] {
		cursor: progress;
	}
	:global(.dark) .plan-row {
		border-color: var(--color-stone-700);
	}
	:global(.dark) .range {
		color: var(--color-stone-400);
	}
	:global(.dark) .action {
		color: var(--color-accent-300);
	}
</style>
