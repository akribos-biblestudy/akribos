import { beforeEach, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { planLibrary } from './library';
import { templates } from './model';

const spec = { ...templates[0]!, start: '2026-12-12' };
beforeEach(() => {
	for (const key of Object.keys(localStorage)) {
		if (key.startsWith('akribos:leseplan-probe:')) localStorage.removeItem(key);
	}
});
it('keeps guest and account progress separate, persists on reopen, and toggles only explicitly', () => {
	const library = planLibrary(null);
	library.add(spec);
	const [created] = get(library).plans;
	expect(created!.done).toEqual([]);
	expect(get(planLibrary('test-account')).plans).toEqual([]);
	library.mark(created!.id, 0);
	const reopened = planLibrary(null);
	expect(get(reopened).plans[0]).toMatchObject({ done: [0], selected: 1 });
	reopened.pause(created!.id, true);
	expect(get(library).plans[0]?.paused).toBe(true);
	reopened.mark(created!.id, 0);
	expect(get(library).plans[0]).toMatchObject({ done: [], selected: 0 });
	reopened.remove(created!.id);
	expect(get(library)).toEqual({ plans: [], active: null });
});

it('records the actual completion time from either surface, removes it on undo and keeps prior ticks undated', () => {
	const key = 'akribos:leseplan-probe:1:gast';
	const old = {
		id: 'old',
		name: 'Die Schöpfung',
		from: 0,
		to: 1,
		amount: 2,
		unit: 'Tage',
		weighted: false,
		start: '2026-12-12',
		selected: 1,
		done: [0]
	};
	localStorage.setItem(key, JSON.stringify({ active: old.id, plans: [old] }));
	const reader = planLibrary(null);
	const details = planLibrary(null);
	expect(get(reader).plans[0]).toMatchObject({ ...old, completedAt: {} });
	vi.useFakeTimers({ toFake: ['Date'] });
	try {
		const first = '2027-02-02T18:12:34.250Z';
		vi.setSystemTime(new Date(first));
		reader.mark(old.id, 1);
		expect(get(details).plans[0]).toMatchObject({ done: [0, 1], completedAt: { 1: first } });
		details.mark(old.id, 1);
		expect(get(reader).plans[0]).toMatchObject({ done: [0], completedAt: {} });
		const second = '2027-02-03T08:30:01.000Z';
		vi.setSystemTime(new Date(second));
		details.mark(old.id, 1);
		expect(get(planLibrary(null)).plans[0]!.completedAt).toEqual({ 1: second });
		expect(get(planLibrary('test-account')).plans).toEqual([]);
	} finally {
		vi.useRealTimers();
	}
});

it('keeps weekday schedules intact on reload and ignores out-of-range completion attempts', () => {
	const shelf = planLibrary(null);
	shelf.add({ ...spec, weekdays: [] });
	expect(get(shelf).plans).toEqual([]);
	shelf.add({ ...spec, weekdays: [1, 4], amount: 2, unit: 'Wochen' });
	const saved = get(planLibrary(null)).plans[0]!;
	expect(saved.weekdays).toEqual([1, 4]);
	shelf.mark(saved.id, 4);
	shelf.mark(saved.id, -1);
	expect(get(shelf).plans[0]).toMatchObject({ done: [], completedAt: {} });
});

it('keeps the active preview navigable when the browser denies writes', () => {
	const library = planLibrary('private-browser');
	const writes = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
		throw new Error('Storage unavailable');
	});
	try {
		library.add(spec);
		const plan = get(planLibrary('private-browser')).plans[0]!;
		expect(plan.name).toBe(spec.name);
		library.mark(plan.id, 0);
		expect(get(planLibrary('private-browser')).plans[0]!.done).toEqual([0]);
	} finally {
		writes.mockRestore();
	}
});
