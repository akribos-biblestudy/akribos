<script lang="ts">
	import Icon from '$lib/components/Icon.svelte';
	import Button from '$lib/components/Button.svelte';
	import { localDate, portions, rangeLabel, type Plan } from './model';
	import { dayNames } from './plan-display';

	let {
		plans,
		readerHref,
		undo
	}: {
		plans: Plan[];
		readerHref: (first: number) => string;
		undo: (id: string, index: number) => void;
	} = $props();

	let filter = $state('');
	let day = $state('');
	let month = $state(new Date());
	let limit = $state(15);
	const today = localDate();
	const longDate = new Intl.DateTimeFormat('de-DE', {
		weekday: 'long',
		day: 'numeric',
		month: 'long',
		year: 'numeric'
	});
	const clock = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
	const dates = $derived.by(() => {
		const year = month.getFullYear(),
			m = month.getMonth();
		return Array.from(
			{ length: new Date(year, m + 1, 0).getDate() },
			(_, i) => new Date(year, m, i + 1)
		);
	});
	const entries = $derived.by(() => {
		const selected = plans.filter((plan) => !filter || plan.id === filter);
		return selected
			.flatMap((plan) => {
				const schedule = portions(plan);
				return plan.done.map((index) => {
					const at = plan.completedAt?.[index];
					return {
						plan,
						index,
						section: schedule[index]!,
						at,
						date: at ? localDate(new Date(at)) : ''
					};
				});
			})
			.sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
	});
	const readDays = $derived(new Set(entries.map((entry) => entry.date).filter(Boolean)));
	const selectedEntries = $derived(day ? entries.filter((entry) => entry.date === day) : entries);
	const sections = $derived(Map.groupBy(selectedEntries.slice(0, limit), (entry) => entry.date));
	function selectDate(value: string) {
		day = value === day ? '' : value;
		limit = 15;
	}
	function changeMonth(by: number) {
		month = new Date(month.getFullYear(), month.getMonth() + by, 1);
		selectDate('');
	}
</script>

<div class="plan-grid history">
	<div>
		<div class="between">
			<h2>Leseverlauf</h2>
			{#if plans.length > 1}
				<select aria-label="Verlauf filtern" bind:value={filter} onchange={() => selectDate('')}>
					<option value="">Alle Pläne</option>
					{#each plans as plan (plan.id)}<option value={plan.id}>{plan.name}</option>{/each}
				</select>
			{/if}
		</div>
		{#if day}
			<button class="reset text-link" type="button" onclick={() => selectDate('')}
				><Icon name="x" class="size-4" /> Alle Lesetage anzeigen</button
			>
		{/if}
		{#if !selectedEntries.length}
			<div class="panel empty">
				<Icon name="book-open" class="size-7" />
				<h3>{day ? 'Kein Eintrag an diesem Tag' : 'Noch keine Abschnitte gelesen'}</h3>
				<p class="muted">
					Wenn du einen Abschnitt als gelesen markierst, erscheint er hier mit dem Lesedatum.
				</p>
			</div>
		{:else}
			{#each [...sections] as [date, events] (date)}
				<section>
					<h3>{date ? longDate.format(new Date(date + 'T12:00:00')) : 'Ohne Lesedatum'}</h3>
					<ul class="panel entries">
						{#each events as entry (entry.plan.id + ':' + entry.index)}
							<li>
								<span class="completion"><Icon name="check" class="size-4" /></span>
								<a href={readerHref(entry.section.first)} title="Erneut lesen">
									<strong>{rangeLabel(entry.section.first, entry.section.last)}</strong>
									<span class="muted">{entry.plan.name}</span>
								</a>
								{#if entry.at}<time datetime={entry.at}>{clock.format(new Date(entry.at))}</time
									>{/if}
								<button
									type="button"
									class="icon-button"
									title="Wieder als offen markieren"
									aria-label={'Wieder als offen markieren · ' +
										rangeLabel(entry.section.first, entry.section.last)}
									onclick={() => undo(entry.plan.id, entry.index)}
									><Icon name="undo" class="size-4" /></button
								>
							</li>
						{/each}
					</ul>
				</section>
			{/each}
			{#if selectedEntries.length > limit}
				<Button type="button" onclick={() => (limit += 15)}>Mehr anzeigen</Button>
			{/if}
		{/if}
	</div>
	<aside class="panel calendar">
		<div class="between">
			<button
				type="button"
				class="icon-button"
				aria-label="Vorheriger Monat"
				onclick={() => changeMonth(-1)}><Icon name="chevron-left" /></button
			>
			<h3>{month.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}</h3>
			<button
				type="button"
				class="icon-button"
				aria-label="Nächster Monat"
				onclick={() => changeMonth(1)}><Icon name="chevron-right" /></button
			>
		</div>
		<div class="month">
			{#each dayNames as title (title)}<span>{title.slice(0, 2)}</span>{/each}
			{#each dates as date, i (date.getTime())}
				{@const key = localDate(date)}
				{@const read = readDays.has(key)}
				<button
					type="button"
					style:grid-column-start={i === 0 ? ((date.getDay() + 6) % 7) + 1 : undefined}
					aria-label={longDate.format(date) + (read ? ' · gelesen' : '')}
					class:read
					class:today={today === key}
					aria-pressed={day === key}
					disabled={!read}
					onclick={() => selectDate(key)}>{i + 1}</button
				>
			{/each}
		</div>
		<div class="legend"><span></span> An diesem Tag gelesen</div>
	</aside>
</div>

<style>
	.history {
		align-items: start;
	}
	select {
		width: auto;
		max-width: 60%;
		margin: 0;
	}
	.empty {
		display: grid;
		justify-items: center;
		gap: 0.7rem;
		text-align: center;
		margin-top: 1.5rem;
		padding: 2.4rem 1.5rem;
	}
	.empty :global(svg) {
		color: var(--plan-accent);
	}
	.empty p {
		max-width: 22rem;
	}
	.entries {
		padding: 0 1.1rem;
	}
	.reset {
		margin-top: 0.7rem;
	}
	section {
		margin: 1.45rem 0;
	}
	section h3 {
		margin-bottom: 0.55rem;
		font: 600 0.87rem/1.5 var(--font-sans);
		color: var(--plan-secondary);
	}
	li {
		display: flex;
		align-items: center;
		gap: 0.85rem;
		padding: 0.85rem 0;
	}
	li + li {
		border-top: 1px solid var(--line);
	}
	li a {
		flex: 1;
		overflow-wrap: anywhere;
		min-width: 0;
	}
	li a:hover strong {
		text-decoration: underline;
	}
	li strong,
	li a span {
		display: block;
	}
	li time {
		font-variant-numeric: tabular-nums;
		font-size: 0.81rem;
		color: var(--plan-secondary);
	}
	.completion {
		background: var(--plan-tint);
		color: var(--plan-accent);
		display: grid;
		place-items: center;
		width: 2rem;
		height: 2rem;
		flex: none;
		border-radius: 50%;
	}
	.month {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: 0.3rem;
		justify-items: center;
		margin: 0.9rem 0;
	}
	.month span,
	.legend {
		font-size: 0.77rem;
		color: var(--plan-secondary);
	}
	.month button {
		border-radius: 50%;
		aspect-ratio: 1;
		width: min(100%, 2.2rem);
		font-size: 0.86rem;
	}
	.month .read,
	.legend span {
		background: var(--plan-accent);
		color: var(--surface-raised);
		font-weight: 600;
	}
	.month button[aria-pressed='true'],
	.month .read:hover {
		outline: 2px solid var(--plan-accent);
		outline-offset: 2px;
	}
	.month button.today:not(.read) {
		box-shadow: inset 0 0 0 1px var(--plan-accent);
	}
	.legend {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		padding-top: 1rem;
		border-top: 1px solid var(--line);
	}
	.legend span {
		width: 0.6rem;
		height: 0.6rem;
		border-radius: 50%;
	}
	@media (max-width: 45rem) {
		li {
			gap: 0.5rem;
		}
		.entries {
			padding: 0 0.8rem;
		}
		.calendar {
			max-width: 25rem;
			width: 100%;
			margin-inline: auto;
		}
	}
</style>
