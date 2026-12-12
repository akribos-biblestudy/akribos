import { describe, expect, it } from 'vitest';
import { BOOKS } from '$lib/bible/books';
import { verseCounts } from './chapter-weights';
import {
	chapters,
	dayCount,
	isoDateAt,
	planStatus,
	portions,
	runningPlan,
	sharedSpec,
	shareQuery,
	templates,
	valid,
	type Plan,
	type PlanSpec
} from './model';
import { planReaderLink } from './reader-link';
import { decodeReaderUrlState, encodeReaderUrlState, readerUrl } from '$lib/reader/url-state';
import { normalizeReaderWorkspace, workspaceFromColumns } from '$lib/reader/workspace';

const spec: PlanSpec = {
	name: 'Die Schöpfung',
	from: 0,
	to: 1,
	amount: 2,
	unit: 'Tage',
	weighted: false,
	start: '2026-12-12'
};
const plan: Plan = { ...spec, id: 'one', selected: 0, done: [] };
const base = 'https://example.test';
describe('Leseplan-Vorschau', () => {
	it('carries real chapter lengths for the entire canon and preserves chapter boundaries', () => {
		expect(verseCounts.map((b) => b.length)).toEqual(BOOKS.map((b) => b.chapters));
		expect(chapters).toHaveLength(1189);
		expect(portions(spec)).toEqual([
			{ first: 0, last: 0, day: 0, verses: 31 },
			{ first: 1, last: 1, day: 1, verses: 25 }
		]);
		const all = { ...templates[0]!, start: spec.start };
		const weighted = portions(all);
		expect(weighted).toHaveLength(365);
		expect(weighted[0]!.first).toBe(0);
		expect(weighted.at(-1)!.last).toBe(1188);
		expect(
			weighted.every(
				(part, i) => part.last >= part.first && (!i || weighted[i - 1]!.last + 1 === part.first)
			)
		).toBe(true);
		expect(weighted).not.toEqual(portions({ ...all, weighted: false }));
	});
	it('offers the complete Bible and each testament as editable, weighted daily templates', () => {
		expect(templates.map((t) => [t.name, t.amount, t.unit])).toEqual([
			['Die ganze Bibel', 1, 'Jahre'],
			['Neues Testament', 3, 'Monate'],
			['Altes Testament', 9, 'Monate']
		]);
		const [whole, nt, ot] = templates;
		expect(whole).toMatchObject({ from: 0, to: chapters.length - 1 });
		expect(ot).toMatchObject({ from: 0, to: nt!.from - 1 });
		expect(chapters[nt!.from]).toMatchObject({ book: 40, chapter: 1 });
		expect(nt!.to).toBe(whole!.to);
		for (const template of templates) {
			expect(template).toMatchObject({ weighted: true, weekdays: [1, 2, 3, 4, 5, 6, 7] });
		}
	});

	it('keeps weekends free, starts on the first selected day and completes on the last tick', () => {
		// 12 December 2026 is a Saturday.
		const weekdays = { ...plan, amount: 8, to: 15, weekdays: [1, 2, 3, 4, 5] };
		expect(portions(weekdays).map((part) => part.day)).toEqual([2, 3, 4, 5, 6]);
		expect(planStatus(weekdays, '2026-12-13')).toBe('upcoming');
		expect(planStatus(weekdays, '2026-12-14')).toBe('running');
		expect(planStatus({ ...weekdays, done: [0, 1, 2, 3, 4] }, '2026-12-18')).toBe('complete');
		expect(portions({ ...weekdays, to: 1 }).map((part) => part.day)).toEqual([2, 6]);
		expect(portions({ ...weekdays, to: 0 }).map((part) => part.day)).toEqual([2]);
	});

	it('keeps calendar dates stable across daylight saving and leap days', () => {
		const selected = { ...spec, start: '2027-03-26', to: 9, amount: 9, weekdays: [7, 1, 5] };
		expect(portions(selected).map((p) => isoDateAt(selected.start, p.day))).toEqual([
			'2027-03-26',
			'2027-03-28',
			'2027-03-29',
			'2027-04-02'
		]);
		expect(isoDateAt('2028-02-28', 1)).toBe('2028-02-29');
		expect(isoDateAt('2028-12-31', 1)).toBe('2029-01-01');
	});

	it('assigns every chapter once on all non-empty weekday combinations', () => {
		for (let mask = 1; mask < 128; mask++) {
			const weekdays = [1, 2, 3, 4, 5, 6, 7].filter((day) => (mask & (1 << (day - 1))) !== 0);
			const mixed = { ...spec, start: '2026-12-12', amount: 24, weekdays, to: 60, weighted: true };
			const available = Array.from({ length: 24 }, (_, i) => i).filter((i) =>
				weekdays.includes(((5 + i) % 7) + 1)
			);
			const schedule = portions(mixed);
			expect(schedule.map((part) => part.day)).toEqual(available);
			expect(
				schedule.flatMap((p) => Array.from({ length: p.last - p.first + 1 }, (_, i) => p.first + i))
			).toEqual(Array.from({ length: 61 }, (_, i) => i));
		}
	});

	it('rejects empty or malformed weekday selections and periods without a match', () => {
		for (const weekdays of [[], [1, 1], [0], [8], [6.5], [1, 2, 3, 4, 5]]) {
			expect(valid({ ...spec, weekdays })).toBe(false);
			expect(portions({ ...spec, weekdays })).toEqual([]);
		}
	});

	it('spaces short readings across the duration and respects calendar months', () => {
		expect(portions({ ...spec, amount: 12 }).map((s) => s.day)).toEqual([0, 11]);
		expect(dayCount({ ...spec, start: '2028-01-31', unit: 'Monate', amount: 1 })).toBe(29);
		expect(valid({ ...spec, start: '2027-02-29' })).toBe(false);
	});
	it('shares only the plan contents and rejects malformed template links', () => {
		const url = new URL('/leseplaene?' + shareQuery({ ...plan }), base);
		expect(sharedSpec(url)).toEqual(spec);
		expect(url.searchParams.has('done')).toBe(false);
		const custom = {
			...plan,
			weekdays: [6, 7],
			done: [1],
			completedAt: { 1: '2026-12-13T21:16:00.000Z' }
		};
		const link = new URL('/leseplaene?' + shareQuery(custom), base);
		expect(sharedSpec(link)).toEqual({ ...spec, weekdays: [6, 7] });
		expect(link.searchParams.has('completedAt')).toBe(false);
		expect(link.searchParams.has('done')).toBe(false);
		link.searchParams.append('weekdays', '1');
		expect(sharedSpec(link)).toBeNull();
		for (const [k, v] of [
			['weight', 'bad'],
			['from', ''],
			['unit', 'Stunden'],
			['n', '-1'],
			['weekdays', ''],
			['weekdays', '1,2,3,4,5'],
			['weekdays', '6,6'],
			['weekdays', '6,7,'],
			['weekdays', '8']
		] as const) {
			const invalid = new URL(url);
			invalid.searchParams.set(k, v);
			expect(sharedSpec(invalid)).toBeNull();
		}
	});
	it('prefers the selected running plan and skips future, completed and paused plans', () => {
		const other = { ...plan, id: 'other' };
		expect(runningPlan([plan, other], other.id, spec.start)?.id).toBe(other.id);
		for (const override of [{ paused: true }, { start: '2026-12-13' }, { done: [0, 1] }]) {
			expect(runningPlan([{ ...plan, ...override }, other], plan.id, spec.start)?.id).toBe(
				other.id
			);
			expect(runningPlan([{ ...plan, ...override }], plan.id, spec.start)).toBeUndefined();
		}
	});
	it('returns to the selected translation and preserves unlinked tabs, search and notes filters', () => {
		const resources = [
			{ id: 'first', kind: 'bible' },
			{ id: 'second', kind: 'bible' },
			{ id: 'notes', kind: 'notes' }
		];
		const viewed = workspaceFromColumns(
			resources.map((r) => r.id),
			{ book: 43, chapter: 3 }
		);
		viewed.focusedTileId = viewed.tiles[1]!.id;
		viewed.tiles[0]!.tabs[0]!.linkSet = null;
		const state = encodeReaderUrlState(
			viewed,
			{ 'tab-1': 'Wort', 'tab-2': 'other' },
			{ query: 'Zeit', tag: '', onlyCurrentPassage: false }
		);
		const link = planReaderLink(
			{ book: 1, chapter: 2 },
			workspaceFromColumns(['first']),
			resources,
			readerUrl('/Joh3', state)
		);
		const result = new URL(link, base);
		const decoded = decodeReaderUrlState(result)!;
		const workspace = normalizeReaderWorkspace(
			decoded.workspace,
			resources.map((r) => r.id)
		);
		expect(result.pathname).toBe('/1Mo2');
		expect(workspace.tiles.map((t) => t.tabs[0]!.resourceId)).toEqual(['first', 'second', 'notes']);
		expect(workspace.tiles[0]!.tabs[0]!.reference).toEqual({ book: 43, chapter: 3 });
		expect(workspace.tiles[1]!.tabs[0]!.reference).toEqual({ book: 1, chapter: 2 });
		expect(workspace.focusedTileId).toBe(workspace.tiles[1]!.id);
		expect(Object.values(decoded.searchQueries)).toEqual(['Wort']);
		expect(result.searchParams.get('notesQuery')).toBe('Zeit');
	});
});
