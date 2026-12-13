<script lang="ts">
	import { getContext, onMount } from 'svelte';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import Button from '$lib/components/Button.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import { REFERENCE_NAVIGATION, type ReferenceNavigation } from '$lib/reader/reference-navigation';
	import {
		chapters,
		planStatus,
		portions,
		portionCount,
		rangeLabel,
		shareQuery,
		sharedSpec,
		type PlanSpec,
		type Plan
	} from '$lib/reading-plans/model';
	import { planLibrary } from '$lib/reading-plans/library';
	import { planReaderLink } from '$lib/reading-plans/reader-link';
	import { durationLabel, readingDate, rhythmLabel } from '$lib/reading-plans/plan-display';
	import PlanEditor from '$lib/reading-plans/PlanEditor.svelte';
	import ReadingHistory from '$lib/reading-plans/ReadingHistory.svelte';
	import './plans.css';

	let { data } = $props();
	const nav = getContext<ReferenceNavigation>(REFERENCE_NAVIGATION);
	const returnTo = $derived(
		nav.returnTo?.userId === (data.user?.id ?? null) ? nav.returnTo.url : null
	);
	const library = $derived(planLibrary(data.user?.id ?? null));
	const plans = $derived($library.plans);
	const syncStatus = $derived(library.status);
	const guests = $derived(library.guestCount);
	const active = $derived(plans.find((plan) => plan.id === $library.active) ?? plans[0]);
	const schedule = $derived(active ? portions(active) : []);
	const selectedIndex = $derived(active?.selected ?? 0);
	const section = $derived(schedule[selectedIndex]);
	const status = $derived(active ? planStatus(active) : null);
	const states = {
		complete: 'Abgeschlossen',
		paused: 'Pausiert',
		upcoming: 'Geplant',
		running: 'Aktiv'
	};
	const shareUrl = $derived(active ? page.url.origin + '/leseplaene?' + shareQuery(active) : '');
	let view = $state<'plans' | 'history' | 'create'>('plans');
	let imported = $state<PlanSpec | null>(null);
	let sharing = $state(false);
	let copied = $state(false);
	const pageSize = 8;
	let pageIndex = $derived(Math.floor(selectedIndex / pageSize));
	const startIndex = $derived(pageIndex * pageSize);

	onMount(() => {
		imported = sharedSpec(page.url);
		if (imported) view = 'create';
		pageIndex = Math.floor(selectedIndex / pageSize);
	});

	function show(next: typeof view) {
		if (imported) replaceState('/leseplaene', page.state);
		view = next;
		sharing = false;
		imported = null;
		pageIndex = Math.floor(selectedIndex / pageSize);
		window.scrollTo(0, 0);
	}
	function add(spec: PlanSpec) {
		library.add(spec);
		show('plans');
		pageIndex = 0;
	}
	function openPlan(plan: Plan) {
		library.select(plan.id);
		show('plans');
		pageIndex = Math.floor(plan.selected / pageSize);
	}
	function readerHref(first: number) {
		return planReaderLink(chapters[first]!, data.workspace, data.readerResources, returnTo);
	}
	function removePlan(plan: Plan) {
		if (
			!confirm(
				'„' +
					plan.name +
					'“ und den zugehörigen Leseverlauf' +
					(data.user ? ' auf allen Geräten' : '') +
					' entfernen?'
			)
		)
			return;
		library.remove(plan.id);
		show('plans');
	}
	async function copy() {
		try {
			await navigator.clipboard.writeText(shareUrl);
			copied = true;
		} catch {
			copied = false;
		}
	}
</script>

<svelte:head><title>Lesepläne · Akribos</title><meta name="robots" content="noindex" /></svelte:head
>

<main class="plans">
	<a href={returnTo ?? '/'} class="back"
		><Icon name="chevron-left" class="size-4" /> Zum Bibeltext</a
	>
	<header class="between">
		<h1>Lesepläne</h1>
		{#if active && view !== 'create'}
			<Button type="button" class="min-h-10" onclick={() => show('create')}
				><Icon name="plus" class="size-4" /> Neuer Plan</Button
			>
		{/if}
	</header>
	<nav class="views" aria-label="Lesepläne">
		<button type="button" aria-pressed={view !== 'history'} onclick={() => show('plans')}>
			<Icon name="book-open" class="size-4" /> Meine Pläne
		</button>
		<button type="button" aria-pressed={view === 'history'} onclick={() => show('history')}>
			<Icon name="calendar" class="size-4" /> Verlauf
		</button>
	</nav>

	{#if data.user && $guests > 0}
		<div class="between panel">
			<p>In diesem Browser gibt es Lesepläne aus dem Gastmodus.</p>
			<Button
				type="button"
				size="sm"
				onclick={() => {
					if (confirm('Gastpläne samt Verlauf in dein Konto verschieben?')) library.takeGuest();
				}}>Gastpläne übernehmen</Button
			>
		</div>
	{/if}

	{#if view === 'history'}
		<ReadingHistory {plans} {readerHref} undo={library.mark} />
	{:else if view === 'create' || !active || !section}
		{#key imported}
			<PlanEditor
				initial={imported}
				onstart={add}
				oncancel={active ? () => show('plans') : undefined}
			/>
		{/key}
	{:else}
		<div class="plan-grid overview">
			<div>
				<section class="summary panel">
					<div class="between">
						<span class="status">{status && states[status]}</span>
						<span class="muted">{active.done.length} von {schedule.length} gelesen</span>
					</div>
					<h2>{active.name}</h2>
					<div class="meta">{rhythmLabel(active.weekdays)} · {durationLabel(active)}</div>
					<progress value={active.done.length} max={schedule.length} aria-label="Lesefortschritt"
					></progress>
					{#if status === 'complete'}
						<div class="between">
							<strong>Alle Abschnitte gelesen</strong>
							<button type="button" class="text-link" onclick={() => show('history')}
								>Verlauf öffnen <Icon name="arrow-right" class="size-4" /></button
							>
						</div>
					{:else}
						<div class="between">
							<div>
								<p class="muted">
									Lesetag {selectedIndex + 1} · {readingDate(active.start, section.day)}
								</p>
								<h3>{rangeLabel(section.first, section.last)}</h3>
							</div>
							<Button href={readerHref(section.first)} variant="primary" class="min-h-11"
								><Icon name="book-open" class="size-4" />Abschnitt lesen</Button
							>
						</div>
					{/if}
				</section>
				<div class="between schedule-heading">
					<h3>Abschnitte</h3>
					{#if schedule.length > pageSize}
						<nav class="paging" aria-label="Abschnitte blättern">
							<button
								class="icon-button"
								aria-label="Zurück"
								type="button"
								disabled={pageIndex === 0}
								onclick={() => pageIndex--}><Icon name="chevron-left" /></button
							>
							<span
								>{startIndex + 1}–{Math.min(startIndex + pageSize, schedule.length)} von {schedule.length}</span
							>
							<button
								class="icon-button"
								aria-label="Weiter"
								type="button"
								disabled={startIndex + pageSize >= schedule.length}
								onclick={() => pageIndex++}><Icon name="chevron-right" /></button
							>
						</nav>
					{/if}
				</div>
				<ol class="schedule panel" start={startIndex + 1}>
					{#each schedule.slice(startIndex, startIndex + pageSize) as item, offset (item.first)}
						{@const i = startIndex + offset}
						{@const done = active.done.includes(i)}
						{@const label = rangeLabel(item.first, item.last)}
						<li class:done>
							<button
								class="check"
								type="button"
								aria-label={(done ? 'Wieder als offen markieren' : 'Als gelesen markieren') +
									' · ' +
									label}
								aria-pressed={done}
								onclick={() => library.mark(active.id, i)}
							>
								<span
									>{#if done}<Icon name="check" class="size-4" />{/if}</span
								>
							</button>
							<a
								href={readerHref(item.first)}
								onclick={() => {
									if (!done) library.select(active.id, i);
								}}
							>
								<span class="muted">{readingDate(active.start, item.day)}</span>
								<strong>{label}</strong>
								<Icon name="chevron-right" class="size-4 shrink-0" />
							</a>
						</li>
					{/each}
				</ol>
			</div>
			<aside>
				{#if plans.length > 1}
					<section class="panel choose-plan">
						<h3>Meine Pläne</h3>
						{#each plans as plan (plan.id)}
							<button
								type="button"
								aria-pressed={active.id === plan.id}
								onclick={() => openPlan(plan)}
							>
								<span
									>{plan.name}<small
										>{states[planStatus(plan)]} · {plan.done.length} von {portionCount(plan)} gelesen</small
									></span
								>
								{#if active.id === plan.id}<Icon name="check" class="size-4 shrink-0" />{/if}
							</button>
						{/each}
					</section>
				{/if}
				<section class="panel settings">
					<h3>Plan verwalten</h3>
					{#if status !== 'complete'}
						<button type="button" onclick={() => library.pause(active.id, !active.paused)}>
							<Icon name="calendar" class="size-4" />{active.paused
								? 'Plan fortsetzen'
								: 'Plan pausieren'}
						</button>
					{/if}
					<button
						type="button"
						aria-expanded={sharing}
						onclick={() => {
							sharing = !sharing;
							copied = false;
						}}><Icon name="link" class="size-4" />Plan teilen</button
					>
					{#if sharing}
						<div class="share">
							<label
								>Link zur Vorlage<input
									readonly
									value={shareUrl}
									onfocus={(e) => e.currentTarget.select()}
								/></label
							>
							<p class="muted">
								Die Vorlage enthält Name, Abschnitt und Termine. Dein Fortschritt bleibt privat.
							</p>
							<Button type="button" size="sm" onclick={copy}
								>{copied ? 'Kopiert' : 'Link kopieren'}</Button
							>
						</div>
					{/if}
					<button type="button" class="remove" onclick={() => removePlan(active)}
						><Icon name="trash" class="size-4" />Plan entfernen</button
					>
				</section>
			</aside>
		</div>
	{/if}
	<p class="local" role="status">
		<Icon name="lock" class="size-3.5" />
		{#if !data.user}Als Gast speicherst du deine Pläne nur in diesem Browser.
		{:else if $syncStatus === 'offline'}Abgleich ausstehend. Deine Änderungen bleiben in diesem
			Browser gespeichert.
		{:else if $syncStatus === 'memory'}Der Browser kann deine Änderungen nicht dauerhaft speichern.
		{:else if $syncStatus === 'pending'}Lesepläne werden abgeglichen …
		{:else}Pläne und Fortschritt sind mit deinem Konto synchronisiert.
		{/if}
		{#if data.user && $syncStatus !== 'pending'}
			<button type="button" class="text-link" onclick={() => library.refresh()}
				>Jetzt abgleichen</button
			>
		{/if}
	</p>
</main>

<style>
	.back,
	.views,
	.views button,
	.local,
	.paging,
	.settings > button {
		display: flex;
		align-items: center;
		gap: 0.45rem;
	}
	.back {
		font-size: 0.84rem;
		color: var(--plan-secondary);
		width: fit-content;
	}
	.back:hover {
		text-decoration: underline;
	}
	header {
		margin: 0.8rem 0 0.4rem;
	}
	h1 {
		font: 600 clamp(2.15rem, 4vw, 2.7rem)/1.22 var(--font-serif);
		letter-spacing: -0.02em;
	}
	.views {
		gap: 1.55rem;
		border-bottom: 1px solid var(--line);
		margin-bottom: 1.55rem;
	}
	.views button {
		padding: 0.75rem 0.1rem;
		border-bottom: 2px solid transparent;
		color: var(--plan-secondary);
		font-size: 0.92rem;
		font-weight: 600;
	}
	.views button[aria-pressed='true'] {
		border-color: var(--plan-accent);
		color: var(--plan-accent);
	}
	.local {
		justify-content: center;
		text-align: center;
		margin: 1.7rem 0 0;
		color: var(--plan-secondary);
		font-size: 0.76rem;
	}
	.local :global(svg) {
		flex: none;
	}
	.summary {
		background: var(--plan-tint);
		border-color: var(--plan-line);
	}
	.summary h2 {
		margin-top: 0.45rem;
		font-size: 1.95rem;
		overflow-wrap: anywhere;
	}
	.summary h3 {
		margin-top: 0.25rem;
	}
	.status {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		font-weight: 600;
		font-size: 0.81rem;
		color: var(--plan-accent);
	}
	.status::before {
		content: '';
		width: 0.48rem;
		height: 0.48rem;
		border-radius: 50%;
		background: currentColor;
	}
	.meta {
		font-size: 0.9rem;
		color: var(--plan-secondary);
		margin-top: 0.2rem;
	}
	progress {
		display: block;
		width: 100%;
		border: 0;
		height: 0.4rem;
		margin: 1rem 0 1.4rem;
		appearance: none;
		border-radius: 2rem;
		overflow: hidden;
		background: var(--plan-line);
	}
	progress::-webkit-progress-bar {
		background: var(--plan-line);
	}
	progress::-webkit-progress-value {
		background: var(--plan-accent);
		border-radius: 1rem;
	}
	progress::-moz-progress-bar {
		background: var(--plan-accent);
		border-radius: 1rem;
	}
	.schedule-heading {
		margin: 1rem 0 0.6rem;
		min-height: 2.5rem;
	}
	.paging {
		font-size: 0.8rem;
		color: var(--plan-secondary);
		font-variant-numeric: tabular-nums;
	}
	.paging button:disabled {
		opacity: 0.35;
	}
	.schedule.panel {
		padding: 0 1rem;
	}
	.schedule li,
	.schedule a {
		display: flex;
		align-items: center;
		gap: 0.8rem;
	}
	.schedule a {
		flex: 1;
		padding: 0.9rem 0;
	}
	.schedule a strong {
		flex: 1;
		font-size: 0.94rem;
		font-weight: 550;
	}
	.schedule a:hover strong {
		text-decoration: underline;
	}
	.schedule li + li,
	.choose-plan button + button {
		border-top: 1px solid var(--line);
	}
	.schedule a .muted {
		width: 7.3rem;
	}
	.check {
		display: grid;
		place-items: center;
		min-height: 2.75rem;
		width: 2.25rem;
	}
	.check span {
		display: grid;
		place-items: center;
		width: 1.45rem;
		height: 1.45rem;
		border: 1px solid var(--color-stone-400);
		border-radius: 50%;
	}
	.done .check span {
		color: var(--surface-raised);
		border-color: var(--plan-accent);
		background: var(--plan-accent);
	}
	.check:hover span {
		box-shadow: 0 0 0 3px var(--plan-line);
	}
	.done strong {
		color: var(--plan-secondary);
	}
	aside {
		display: grid;
		align-content: start;
		gap: 1.1rem;
	}
	aside h3 {
		margin-bottom: 0.55rem;
	}
	.settings > button,
	.choose-plan button {
		width: 100%;
		text-align: left;
		padding: 0.62rem 0;
		font-size: 0.92rem;
		gap: 0.7rem;
		overflow-wrap: anywhere;
	}
	.settings > button:hover,
	.choose-plan button:hover,
	.choose-plan button[aria-pressed='true'] {
		color: var(--plan-accent);
	}
	.settings .remove {
		color: var(--plan-secondary);
	}
	.settings .remove:hover {
		color: var(--color-red-600);
	}
	.choose-plan button {
		display: flex;
		align-items: center;
		justify-content: space-between;
		font-weight: 600;
	}
	.choose-plan small {
		display: block;
		font-weight: 400;
		color: var(--plan-secondary);
		font-size: 0.8rem;
		margin-top: 0.18rem;
	}
	.share {
		display: grid;
		gap: 0.5rem;
		justify-items: start;
		padding: 0.55rem 0;
		border-block: 1px solid var(--line);
	}
	.share label {
		width: 100%;
		min-width: 0;
	}
	@media (max-width: 45rem) {
		.views {
			margin-bottom: 1.05rem;
		}
		.views button {
			font-size: 0.88rem;
		}
		.schedule a {
			display: grid;
			grid-template-columns: 1fr auto;
			gap: 0.1rem 0.5rem;
		}
		.schedule a :global(svg) {
			grid-column: 2;
			grid-row: 1/3;
		}
		.schedule li {
			gap: 0.5rem;
		}
		.schedule.panel {
			padding: 0 0.7rem;
		}
		.summary h2 {
			font-size: 1.6rem;
		}
		.overview:has(.choose-plan) {
			display: flex;
			flex-direction: column;
		}
		.overview aside {
			display: contents;
		}
		.choose-plan {
			order: -1;
		}
		.local {
			align-items: baseline;
			text-align: left;
		}
	}
</style>
