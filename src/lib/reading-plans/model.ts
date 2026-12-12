import { BOOKS } from '$lib/bible/books';
import { bookName, bookShortName } from '$lib/bible/book-names';
import { verseCounts } from './chapter-weights';

export const chapters = BOOKS.flatMap((book) =>
	Array.from({ length: book.chapters }, (_, index) => ({
		book: book.id,
		chapter: index + 1,
		verses: verseCounts[book.id - 1]?.[index] ?? 1
	}))
);
export type Chapter = (typeof chapters)[number];
export const allWeekdays = [1, 2, 3, 4, 5, 6, 7];
export type PlanUnit = 'Tage' | 'Wochen' | 'Monate' | 'Jahre';
export type PlanSpec = {
	name: string;
	from: number;
	to: number;
	amount: number;
	unit: PlanUnit;
	weighted: boolean;
	start: string;
	/** ISO weekdays. Existing plans without this field use every day. */
	weekdays?: number[];
};
export type Plan = PlanSpec & {
	id: string;
	done: number[];
	completedAt?: Record<number, string>;
	selected: number;
	paused?: boolean;
};
export type Portion = { first: number; last: number; day: number; verses: number };

export const indexOfChapter = (book: number, chapter: number) =>
	chapters.findIndex((c) => c.book === book && c.chapter === chapter);
export function rangeLabel(first: number, last: number) {
	const a = chapters[first]!,
		b = chapters[last]!;
	if (a.book === b.book)
		return `${bookName(a.book)} ${a.chapter}${a.chapter === b.chapter ? '' : `–${b.chapter}`}`;
	return `${bookShortName(a.book)} ${a.chapter} – ${bookShortName(b.book)} ${b.chapter}`;
}
export function localDate(now = new Date()) {
	return [
		now.getFullYear(),
		String(now.getMonth() + 1).padStart(2, '0'),
		String(now.getDate()).padStart(2, '0')
	].join('-');
}
export function isoDateAt(start: string, day: number) {
	return new Date(Date.parse(start + 'T00:00:00Z') + day * 86400000).toISOString().slice(0, 10);
}
export function dayCount(spec: PlanSpec) {
	if (spec.unit === 'Tage') return spec.amount;
	if (spec.unit === 'Wochen') return 7 * spec.amount;
	const d = new Date(spec.start + 'T00:00:00Z');
	const month = d.getUTCMonth() + spec.amount * (spec.unit === 'Monate' ? 1 : 12);
	const end = new Date(d);
	end.setUTCMonth(month + 1, 0);
	end.setUTCDate(Math.min(d.getUTCDate(), end.getUTCDate()));
	return (+end - +d) / 86400000;
}
function readingDays(spec: PlanSpec) {
	const date = new Date(spec.start + 'T00:00:00Z');
	const weekdays = spec.weekdays === undefined ? allWeekdays : spec.weekdays;
	const validFields =
		typeof spec.name === 'string' &&
		!!spec.name.trim() &&
		typeof spec.weighted === 'boolean' &&
		spec.name.length <= 80 &&
		Number.isInteger(spec.from) &&
		Number.isInteger(spec.to) &&
		spec.from >= 0 &&
		spec.from <= spec.to &&
		spec.to < chapters.length &&
		Number.isInteger(spec.amount) &&
		spec.amount > 0 &&
		spec.amount <= 366 &&
		['Tage', 'Wochen', 'Monate', 'Jahre'].includes(spec.unit) &&
		/^\d{4}-\d{2}-\d{2}$/.test(spec.start) &&
		Number.isFinite(+date) &&
		date.toISOString().slice(0, 10) === spec.start &&
		Array.isArray(weekdays) &&
		weekdays.length > 0 &&
		weekdays.length <= 7 &&
		weekdays.every((day) => allWeekdays.includes(day)) &&
		new Set(weekdays).size === weekdays.length;
	if (!validFields) return null;

	// Work in complete seven-day blocks relative to the start, even across a clock change.
	const days = dayCount(spec);
	const startIndex = (date.getUTCDay() + 6) % 7;
	const offsets = weekdays.map((day) => (day - 1 - startIndex + 7) % 7).sort((a, b) => a - b);
	const available =
		Math.floor(days / 7) * offsets.length + offsets.filter((day) => day < days % 7).length;
	if (available === 0) return null;
	const count = Math.min(available, spec.to - spec.from + 1);
	return {
		count,
		offsetAt(index: number) {
			const slot = count === 1 ? 0 : Math.round((index * (available - 1)) / (count - 1));
			return Math.floor(slot / offsets.length) * 7 + offsets[slot % offsets.length]!;
		}
	};
}

export function portionCount(spec: PlanSpec) {
	return readingDays(spec)?.count ?? 0;
}
export function valid(spec: PlanSpec) {
	return portionCount(spec) > 0;
}
/** Cut at the nearest whole chapter and reserve one chapter for every remaining reading day. */
export function portions(spec: PlanSpec): Portion[] {
	const schedule = readingDays(spec);
	if (!schedule) return [];
	const { count, offsetAt } = schedule;
	const weights = [0],
		verses = [0];
	for (let i = spec.from; i <= spec.to; i++) {
		const weight = chapters[i]!.verses;
		weights.push(weights.at(-1)! + (spec.weighted ? weight : 1));
		verses.push(verses.at(-1)! + weight);
	}
	const parts: Portion[] = [];
	let left = 0;
	for (let i = 1; i <= count; i++) {
		const target = (weights.at(-1)! * i) / count,
			limit = weights.length - 1 - (count - i);
		let right = left + 1;
		while (
			right < limit &&
			Math.abs(weights[right + 1]! - target) <= Math.abs(weights[right]! - target)
		)
			right++;
		parts.push({
			first: spec.from + left,
			last: spec.from + right - 1,
			day: offsetAt(i - 1),
			verses: verses[right]! - verses[left]!
		});
		left = right;
	}
	return parts;
}
export function planStatus(plan: Plan, today = localDate()) {
	const schedule = readingDays(plan);
	if (!schedule) return 'upcoming';
	if (plan.done.length === schedule.count) return 'complete';
	if (plan.paused) return 'paused';
	if (isoDateAt(plan.start, schedule.offsetAt(0)) > today) return 'upcoming';
	return 'running';
}

export function runningPlan(plans: Plan[], preferred: string | null, today = localDate()) {
	const running = plans.filter((plan) => planStatus(plan, today) === 'running');
	return running.find((plan) => plan.id === preferred) ?? running[0];
}

const newTestament = indexOfChapter(40, 1);
export const templates = [
	{
		name: 'Die ganze Bibel',
		from: 0,
		to: chapters.length - 1,
		amount: 1,
		unit: 'Jahre',
		weighted: true,
		weekdays: [...allWeekdays]
	},
	{
		name: 'Neues Testament',
		from: newTestament,
		to: chapters.length - 1,
		amount: 3,
		unit: 'Monate',
		weighted: true,
		weekdays: [...allWeekdays]
	},
	{
		name: 'Altes Testament',
		from: 0,
		to: newTestament - 1,
		amount: 9,
		unit: 'Monate',
		weighted: true,
		weekdays: [...allWeekdays]
	}
] satisfies Omit<PlanSpec, 'start'>[];
export function shareQuery(spec: PlanSpec) {
	return new URLSearchParams({
		name: spec.name,
		from: String(spec.from),
		to: String(spec.to),
		n: String(spec.amount),
		unit: spec.unit,
		weight: spec.weighted ? '1' : '0',
		start: spec.start,
		...(spec.weekdays && { weekdays: spec.weekdays.join(',') })
	}).toString();
}
export function sharedSpec(url: URL): PlanSpec | null {
	const p = url.searchParams;
	if (!['name', 'from', 'to', 'n', 'unit', 'weight', 'start'].every((k) => p.has(k))) return null;
	if (['from', 'to', 'n'].some((key) => !/^\d+$/.test(p.get(key)!))) return null;
	if (!['0', '1'].includes(p.get('weight')!)) return null;
	const weekdays = p.get('weekdays');
	if (
		weekdays !== null &&
		(!/^[1-7](,[1-7]){0,6}$/.test(weekdays) || p.getAll('weekdays').length !== 1)
	)
		return null;
	const spec: PlanSpec = {
		name: p.get('name')!,
		...(weekdays !== null && { weekdays: weekdays.split(',').map(Number) }),
		from: Number(p.get('from')),
		to: Number(p.get('to')),
		amount: Number(p.get('n')),
		unit: p.get('unit') as PlanUnit,
		weighted: p.get('weight') === '1',
		start: p.get('start')!
	};
	return valid(spec) ? spec : null;
}
