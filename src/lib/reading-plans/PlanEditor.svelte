<script lang="ts">
	import { untrack } from 'svelte';
	import Icon from '$lib/components/Icon.svelte';
	import Button from '$lib/components/Button.svelte';
	import { BOOKS } from '$lib/bible/books';
	import { bookName } from '$lib/bible/book-names';
	import {
		allWeekdays,
		chapters,
		indexOfChapter,
		isoDateAt,
		localDate,
		portions,
		rangeLabel,
		templates,
		type PlanSpec
	} from './model';
	import {
		dayNames,
		durationLabel,
		readingDate,
		rhythmLabel,
		singular,
		workWeek
	} from './plan-display';

	let {
		initial,
		onstart,
		oncancel
	}: { initial: PlanSpec | null; onstart: (value: PlanSpec) => void; oncancel?: () => void } =
		$props();

	const first = untrack(() => initial ?? { ...templates[0]!, start: localDate() });
	let name = $state(first.name);
	let fromBook = $state(chapters[first.from]!.book);
	let fromChapter = $state(chapters[first.from]!.chapter);
	let toBook = $state(chapters[first.to]!.book);
	let toChapter = $state(chapters[first.to]!.chapter);
	let start = $state(first.start);
	let amount = $state(first.amount);
	let unit = $state(first.unit);
	let weighted = $state(first.weighted);
	const modes = ['Jeden Tag', 'Montag bis Freitag', 'Eigene Auswahl'];
	let mode = $state(
		first.weekdays?.length === 5 && workWeek.every((day) => first.weekdays?.includes(day))
			? 1
			: (first.weekdays?.length ?? 7) === 7
				? 0
				: 2
	);
	let custom = $state(first.weekdays ?? allWeekdays);
	let selectedTemplate = $state(untrack(() => (initial ? null : templates[0]!.name)));
	let customRange = $state(untrack(() => !!initial));
	const weekdays = $derived(mode === 0 ? allWeekdays : mode === 1 ? workWeek : custom);
	const spec = $derived({
		name,
		from: indexOfChapter(fromBook, fromChapter),
		to: indexOfChapter(toBook, toChapter),
		start,
		amount,
		unit,
		weighted,
		weekdays
	});
	const preview = $derived(portions(spec));
	const issue = $derived.by(() => {
		if (!weekdays.length) return 'Wähle mindestens einen Lesetag aus.';
		if (!name.trim()) return 'Gib deinem Plan einen Namen.';
		if (spec.from < 0 || spec.to < spec.from) return 'Prüfe das erste und letzte Kapitel.';
		if (!start || !Number.isInteger(amount) || amount < 1 || amount > 366)
			return 'Prüfe Beginn und Dauer.';
		if (!preview.length)
			return 'In diesem Zeitraum liegt keiner deiner Lesetage. Wähle weitere Tage oder verlängere die Dauer.';
		return '';
	});

	function useTemplate(proposal: (typeof templates)[number]) {
		selectedTemplate = proposal.name;
		name = proposal.name;
		fromBook = chapters[proposal.from]!.book;
		fromChapter = chapters[proposal.from]!.chapter;
		toBook = chapters[proposal.to]!.book;
		toChapter = chapters[proposal.to]!.chapter;
		amount = proposal.amount;
		unit = proposal.unit;
		weighted = proposal.weighted;
		customRange = false;
	}
	function chooseCustom() {
		if (selectedTemplate !== null) {
			name = 'Mein Leseplan';
			fromBook = 43;
			toBook = fromBook;
			fromChapter = 1;
			toChapter = BOOKS[toBook - 1]!.chapters;
			amount = 7;
			unit = 'Tage';
			weighted = true;
		}
		selectedTemplate = null;
		customRange = true;
	}
	function toggleDay(day: number) {
		const selected = weekdays;
		custom = selected.includes(day)
			? selected.filter((value) => value !== day)
			: [...selected, day].sort();
		mode = 2;
	}
	function chooseMode(next: number) {
		if (next === 2 && mode !== 2) custom = [...weekdays];
		mode = next;
	}
</script>

{#snippet rangeFields()}
	<div class="between">
		<h3>Umfang</h3>
		<button
			type="button"
			class="adjust"
			aria-expanded={customRange}
			disabled={spec.from < 0 || spec.to < spec.from}
			onclick={() => {
				selectedTemplate = null;
				customRange = !customRange;
			}}
		>
			<Icon name="pencil" class="size-3.5" />{customRange ? 'Fertig' : 'Abschnitt anpassen'}
		</button>
	</div>
	{#if customRange || spec.from < 0 || spec.to < spec.from}
		<div class="two">
			<fieldset>
				<legend>Von</legend>
				<div class="bounds">
					<select
						aria-label="Von Buch"
						value={fromBook}
						onchange={(e) => {
							fromBook = Number(e.currentTarget.value);
							fromChapter = 1;
						}}
					>
						{#each BOOKS as book (book.id)}<option value={book.id}>{bookName(book.id)}</option
							>{/each}
					</select>
					<input
						aria-label="Startkapitel"
						type="number"
						min="1"
						max={BOOKS[fromBook - 1]!.chapters}
						bind:value={fromChapter}
						required
					/>
				</div>
			</fieldset>
			<fieldset>
				<legend>Bis einschließlich</legend>
				<div class="bounds">
					<select
						aria-label="Bis Buch"
						value={toBook}
						onchange={(e) => {
							toBook = Number(e.currentTarget.value);
							toChapter = BOOKS[toBook - 1]!.chapters;
						}}
					>
						{#each BOOKS as book (book.id)}<option value={book.id}>{bookName(book.id)}</option
							>{/each}
					</select>
					<input
						aria-label="Endkapitel"
						type="number"
						min="1"
						max={BOOKS[toBook - 1]!.chapters}
						bind:value={toChapter}
						required
					/>
				</div>
			</fieldset>
		</div>
	{:else}
		<p class="muted">{rangeLabel(spec.from, spec.to)} · {spec.to - spec.from + 1} Kapitel</p>
	{/if}
	<label>Name des Plans<input bind:value={name} maxlength="80" required /></label>
{/snippet}

<form
	onsubmit={(e) => {
		e.preventDefault();
		if (!issue) onstart(spec);
	}}
>
	<div class="between">
		<h2>{initial ? 'Geteilte Vorlage übernehmen' : 'Neuen Leseplan erstellen'}</h2>
		{#if oncancel}<Button type="button" variant="ghost" onclick={oncancel}>Abbrechen</Button>{/if}
	</div>
	<div class="templates" role="group" aria-label="Neuen Leseplan erstellen">
		{#each templates as proposal, i (proposal.name)}
			{@const selected = selectedTemplate === proposal.name}
			<button
				class="template"
				type="button"
				aria-label={proposal.name}
				aria-pressed={selected}
				onclick={() => useTemplate(proposal)}
			>
				<span class="cover" class:blue={i === 1} class:ochre={i === 2} aria-hidden="true"></span>
				<span><strong>{proposal.name}</strong><small>{durationLabel(proposal)}</small></span>
				{#if selected}<span class="choice"
						><Icon name="check" class="size-3.5" strokeWidth={2.6} /></span
					>{/if}
			</button>
		{/each}
		<button
			class="template"
			type="button"
			aria-label="Eigene Auswahl"
			aria-pressed={selectedTemplate === null}
			onclick={chooseCustom}
		>
			<span class="cover notebook" aria-hidden="true"><Icon name="pencil" class="size-4" /></span>
			<span><strong>Eigene Auswahl</strong><small>Frei festlegen</small></span>
			{#if selectedTemplate === null}<span class="choice"
					><Icon name="check" class="size-3.5" strokeWidth={2.6} /></span
				>{/if}
		</button>
	</div>
	<div class="plan-grid">
		<div class="panel controls">
			{#if customRange}{@render rangeFields()}
				<hr />{/if}
			<fieldset>
				<legend class="section-title">Lesetage</legend>
				<div class="rhythm" role="group" aria-label="Rhythmus">
					{#each modes as label, i (label)}
						<button type="button" aria-pressed={mode === i} onclick={() => chooseMode(i)}
							>{label}</button
						>
					{/each}
				</div>
				<div class="days" role="group" aria-label="Einzelne Wochentage">
					{#each dayNames as day, index (day)}
						<button
							type="button"
							aria-label={day}
							aria-pressed={weekdays.includes(index + 1)}
							onclick={() => toggleDay(index + 1)}>{day.slice(0, 2)}</button
						>
					{/each}
				</div>
			</fieldset>
			<div class="two">
				<label>Beginn<input type="date" bind:value={start} required /></label>
				<fieldset>
					<legend>Dauer</legend>
					<div class="duration">
						<input
							aria-label="Anzahl"
							type="number"
							min="1"
							max="366"
							bind:value={amount}
							required
						/>
						<select aria-label="Zeiteinheit" bind:value={unit}>
							{#each Object.entries(singular) as [value, single] (value)}
								<option {value}>{amount === 1 ? single : value}</option>
							{/each}
						</select>
					</div>
				</fieldset>
			</div>
			<label class="weighting"
				><input type="checkbox" bind:checked={weighted} /> Kapitel nach ihrer Verszahl gewichten</label
			>
			{#if !customRange}<hr />
				{@render rangeFields()}{/if}
		</div>
		<aside class="panel preview">
			<h3>Dein Leseplan</h3>
			<div aria-live="polite">
				{#if issue}
					<p class="warning">{issue}</p>
				{:else}
					{@const finish = isoDateAt(start, preview.at(-1)!.day)}
					<p class="muted">
						{preview.length === 1 ? '1 Abschnitt' : preview.length + ' Abschnitte'} · {rhythmLabel(
							weekdays
						)}
					</p>
					<ol>
						{#each preview.slice(0, 3) as item (item.first)}
							<li>
								<span class="dot"></span>
								<div>
									<time datetime={isoDateAt(start, item.day)}>{readingDate(start, item.day)}</time>
									<strong>{rangeLabel(item.first, item.last)}</strong>
								</div>
								<small>{item.verses} Verse</small>
							</li>
						{/each}
					</ol>
					{#if preview.length > 3}
						<p class="finish">
							<Icon name="calendar" class="size-4" />Letzter Abschnitt am {new Date(
								finish + 'T00:00:00Z'
							).toLocaleDateString('de-DE', {
								day: 'numeric',
								month: 'long',
								year: 'numeric',
								timeZone: 'UTC'
							})}
						</p>
					{/if}
				{/if}
			</div>
			<Button variant="primary" class="min-h-11 w-full" disabled={!!issue}
				>Plan starten <Icon name="arrow-right" class="size-4" /></Button
			>
		</aside>
	</div>
</form>

<style>
	.templates {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 0.85rem;
		margin: 0.9rem 0 1.5rem;
	}
	.template {
		display: flex;
		align-items: center;
		text-align: left;
		gap: 0.9rem;
		position: relative;
		padding: 1.25rem 1.35rem 1.25rem 1rem;
		border: 1px solid var(--line);
		border-radius: 1rem;
		background: var(--surface-raised);
		transition:
			border-color 0.15s,
			background 0.15s;
	}
	.template:hover,
	.template[aria-pressed='true'] {
		border-color: var(--plan-accent);
		background: var(--plan-tint);
	}
	.template[aria-pressed='true'] {
		box-shadow: inset 0 0 0 1px var(--plan-accent);
	}
	.template strong {
		display: block;
		font: 600 1.16rem/1.1 var(--font-serif);
	}
	.template small {
		display: block;
		font-size: 0.81rem;
		margin-top: 0.3rem;
	}
	.choice {
		position: absolute;
		display: grid;
		place-items: center;
		top: 0.4rem;
		right: 0.4rem;
		color: var(--surface-raised);
		background: var(--plan-accent);
		border-radius: 50%;
		width: 1.12rem;
		height: 1.12rem;
	}
	.cover {
		--cloth: #315e47;
		position: relative;
		flex: none;
		width: 2.5rem;
		height: 3.3rem;
		transform: rotate(-6deg);
		border-radius: 3px 4px 4px 3px;
		background:
			linear-gradient(90deg, #0003, transparent 9%, #fff2 12%, #0002 15%, transparent 19%),
			var(--cloth);
		box-shadow:
			inset 0 -2px var(--cloth),
			inset 0 -4px #f4e7ca,
			1px 3px 4px #261d1026;
	}
	.cover.blue {
		--cloth: #45647b;
	}
	.cover.ochre {
		--cloth: #956137;
	}
	.cover.notebook {
		--cloth: #725775;
		display: grid;
		place-items: center;
		padding: 0 0 0.25rem 0.25rem;
		color: #f4e7ca;
	}
	.cover:not(.notebook)::before,
	.cover:not(.notebook)::after {
		content: '';
		position: absolute;
		left: 55%;
		top: 43%;
		transform: translate(-50%, -50%);
		background: #ebd6a5;
	}
	.cover::before {
		height: 36%;
		width: 1.5px;
	}
	.cover::after {
		height: 1.5px;
		width: 28%;
		margin-top: -0.18rem;
	}
	.controls {
		display: grid;
		gap: 1.15rem;
		min-width: 0;
	}
	.controls .between {
		margin-bottom: -0.8rem;
	}
	.rhythm,
	.days {
		display: grid;
		align-items: stretch;
		gap: 0.35rem;
	}
	.rhythm {
		grid-template-columns: 1fr 1.4fr 1.25fr;
		margin: 0.65rem 0 0.95rem;
		background: var(--paper-deep);
		padding: 0.25rem;
		border-radius: 0.75rem;
	}
	.rhythm button {
		padding: 0.52rem 0.25rem;
		border-radius: 0.55rem;
		font-size: 0.82rem;
		font-weight: 550;
		line-height: 1.25;
		color: var(--plan-secondary);
	}
	.rhythm button[aria-pressed='true'] {
		box-shadow: 0 1px 4px #1a251c1c;
		background: var(--surface-raised);
		color: var(--plan-accent);
		font-weight: 650;
	}
	.days {
		grid-template-columns: repeat(7, minmax(0, 1fr));
		justify-items: center;
	}
	.days button {
		width: min(2.6rem, 100%);
		aspect-ratio: 1;
		border: 1px solid var(--line);
		border-radius: 50%;
		font-weight: 600;
		font-size: 0.82rem;
	}
	.days button[aria-pressed='true'] {
		background: var(--plan-accent);
		color: var(--surface-raised);
		border-color: var(--plan-accent);
	}
	.days button:hover,
	.rhythm button:hover {
		box-shadow: 0 0 0 2px var(--plan-line);
	}
	.two {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 1rem;
	}
	.bounds,
	.duration {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 4.3rem;
		gap: 0.45rem;
	}
	.duration {
		grid-template-columns: 4.7rem minmax(0, 1fr);
	}
	.weighting,
	.adjust,
	.finish {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.85rem;
	}
	.weighting {
		font-weight: 450;
		cursor: pointer;
	}
	.weighting input {
		width: 1.1rem;
		height: 1.1rem;
		accent-color: var(--plan-accent);
	}
	.adjust {
		color: var(--plan-accent);
		font-weight: 600;
		min-height: 2.25rem;
	}
	.preview {
		background: var(--plan-tint);
		border-color: var(--plan-line);
		align-self: start;
	}
	.preview .muted {
		margin-top: 0.25rem;
	}
	.preview ol {
		margin: 1rem 0 1.4rem;
	}
	.preview li {
		position: relative;
		display: grid;
		grid-template-columns: 0.6rem 1fr auto;
		gap: 0.7rem;
		align-items: center;
		padding: 0.5rem 0;
	}
	.preview li:not(:last-child)::after {
		content: '';
		position: absolute;
		top: 50%;
		bottom: -50%;
		left: 0.27rem;
		width: 1px;
		background: var(--plan-line);
	}
	.dot {
		border: 2px solid var(--plan-accent);
		border-radius: 50%;
		width: 0.6rem;
		height: 0.6rem;
		z-index: 1;
		background: var(--surface-raised);
	}
	.preview li:first-child .dot {
		background: var(--plan-accent);
	}
	time,
	small,
	.finish {
		color: var(--plan-secondary);
		font-size: 0.8rem;
	}
	.preview strong {
		display: block;
		font-size: 0.98rem;
	}
	.finish {
		margin-bottom: 1.25rem;
	}
	.warning {
		margin: 1rem 0 1.25rem;
		color: light-dark(#8a4018, #ffc790);
		font-size: 0.92rem;
	}
	hr {
		border-color: var(--line);
	}
	@media (max-width: 59rem) {
		.templates {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@media (max-width: 45rem) {
		.templates {
			gap: 0.5rem;
			margin-bottom: 0.9rem;
		}
		.template {
			padding: 0.9rem 1.1rem 0.9rem 0.8rem;
			gap: 0.65rem;
			border-radius: 0.8rem;
		}
		.cover {
			width: 1.85rem;
			height: 2.55rem;
		}
		.template strong {
			font-size: 1.05rem;
		}
		.template small {
			font-size: 0.75rem;
		}
		.choice {
			width: 1rem;
			height: 1rem;
		}
		.rhythm {
			gap: 0;
		}
		.rhythm button {
			font-size: 0.8rem;
			min-height: 2.65rem;
		}
		.days {
			gap: 0.2rem;
		}
		.controls {
			gap: 1rem;
		}
	}
	@media (max-width: 35rem) {
		.two {
			grid-template-columns: minmax(0, 1fr);
			gap: 0.8rem;
		}
	}
	@media (max-width: 23rem) {
		.template {
			padding-inline: 0.5rem 1rem;
			gap: 0.5rem;
		}
		.cover {
			width: 1.6rem;
			height: 2.25rem;
		}
		.template strong {
			font-size: 0.95rem;
		}
		.choice {
			right: 0.2rem;
			top: 0.2rem;
		}
	}
</style>
