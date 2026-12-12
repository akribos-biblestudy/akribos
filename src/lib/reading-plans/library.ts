import { writable } from 'svelte/store';
import { portionCount, valid, type Plan, type PlanSpec } from './model';
type Library = { plans: Plan[]; active: string | null };
const empty = (): Library => ({ plans: [], active: null });
const temporary = new Map<string, Library>();

function restorePlan(plan: Plan): Plan | null {
	if (!plan || typeof plan.id !== 'string' || !Array.isArray(plan.done)) return null;
	const count = portionCount(plan);
	if (!count) return null;
	const inRange = (index: number) => Number.isInteger(index) && index >= 0 && index < count;
	const done = [...new Set(plan.done.filter(inRange))];
	const completedAt: Record<number, string> = {};
	for (const index of done) {
		const value = plan.completedAt?.[index];
		if (typeof value === 'string' && Number.isFinite(Date.parse(value))) {
			completedAt[index] = new Date(value).toISOString();
		}
	}
	return { ...plan, done, completedAt, selected: inRange(plan.selected) ? plan.selected : 0 };
}

/** The preview keeps progress on this browser, with independent storage for the guest and each account. */
export function planLibrary(owner: string | null) {
	const key = 'akribos:leseplan-probe:1:' + (owner ?? 'gast');

	function read() {
		if (typeof window === 'undefined') return empty();
		const fallback = temporary.get(key);
		if (fallback) return fallback;
		try {
			const stored = window.localStorage.getItem(key);
			if (!stored) return empty();
			const value = JSON.parse(stored);
			if (Array.isArray(value.plans)) {
				const plans = (value.plans as Plan[]).map(restorePlan).filter((plan) => plan !== null);
				const active = plans.some((p) => p.id === value.active)
					? value.active
					: (plans[0]?.id ?? null);
				return { plans, active };
			}
		} catch {
			/* Browsers can deny persistent storage. The current view remains usable. */
		}
		return empty();
	}
	const value = writable<Library>(empty(), (set) => {
		if (typeof window === 'undefined') return;
		const sync = () => set(read());
		const stored = (event: StorageEvent) => {
			if (event.key === key || event.key === null) sync();
		};
		window.addEventListener('storage', stored);
		window.addEventListener(key, sync);
		sync();
		return () => {
			window.removeEventListener('storage', stored);
			window.removeEventListener(key, sync);
		};
	});
	function write(fn: (library: Library) => Library) {
		const memory = fn(read());
		try {
			window.localStorage.setItem(key, JSON.stringify(memory));
			temporary.delete(key);
		} catch {
			temporary.set(key, memory);
		}
		value.set(memory);
		window.dispatchEvent(new Event(key));
	}
	return {
		subscribe: value.subscribe,
		add(spec: PlanSpec) {
			if (!valid(spec)) return;
			const plan = {
				...spec,
				name: spec.name.trim(),
				id: Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) =>
					n.toString(16).padStart(8, '0')
				).join(''),
				done: [],
				completedAt: {},
				selected: 0
			};
			write((lib) => ({ plans: [...lib.plans, plan], active: plan.id }));
		},
		select(id: string, index?: number) {
			write((lib) => ({
				active: id,
				plans: lib.plans.map((p) =>
					p.id !== id || index === undefined ? p : { ...p, selected: index }
				)
			}));
		},
		mark(id: string, index: number) {
			write((lib) => {
				const plans = lib.plans.map((plan) => {
					if (plan.id !== id) return plan;
					const count = portionCount(plan);
					if (!Number.isInteger(index) || index < 0 || index >= count) return plan;
					const done = new Set(plan.done);
					const completedAt = { ...plan.completedAt };
					if (done.delete(index)) {
						delete completedAt[index];
					} else {
						done.add(index);
						completedAt[index] = new Date().toISOString();
					}
					let next = 0;
					while (done.has(next)) next++;
					return { ...plan, done: [...done], completedAt, selected: next === count ? index : next };
				});
				return { ...lib, plans };
			});
		},
		pause(id: string, paused: boolean) {
			write((lib) => ({
				...lib,
				plans: lib.plans.map((p) => (p.id === id ? { ...p, paused } : p))
			}));
		},
		remove(id: string) {
			write((lib) => {
				const plans = lib.plans.filter((p) => p.id !== id);
				return { plans, active: lib.active === id ? (plans[0]?.id ?? null) : lib.active };
			});
		}
	};
}
