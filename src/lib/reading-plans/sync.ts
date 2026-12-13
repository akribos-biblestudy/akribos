import { portionCount, type Plan } from './model';

export type Library = { plans: Plan[]; active: string | null };
export type Change =
	| { kind: 'add'; plan: Plan; imported?: boolean }
	| { kind: 'mark'; id: string; index: number; at: string | null }
	| { kind: 'pause'; id: string; paused: boolean }
	| { kind: 'select'; id: string; index?: number }
	| { kind: 'remove'; id: string };

export const emptyLibrary = (): Library => ({ plans: [], active: null });

// One explicit intent at a time. No replayed toggle or stale device snapshot can
// replace progress on another day. Only an add can introduce a plan.
export function applyChange(library: Library, change: Change): Library {
	const { plans, active } = library;
	if (change.kind === 'add') {
		if (plans.some((p) => p.id === change.plan.id)) return library;
		return {
			plans: [...plans, change.plan],
			active: change.imported && active ? active : change.plan.id
		};
	}
	const plan = plans.find((p) => p.id === change.id);
	if (!plan) return library;
	const replace = (updated: Plan, selected = active) => ({
		plans: plans.map((p) => (p === plan ? updated : p)),
		active: selected
	});
	switch (change.kind) {
		case 'remove': {
			const kept = plans.filter((p) => p !== plan);
			return { plans: kept, active: active === plan.id ? (kept[0]?.id ?? null) : active };
		}
		case 'pause':
			return replace({ ...plan, paused: change.paused });
		case 'select':
			if (change.index !== undefined && !validIndex(plan, change.index)) return library;
			return replace(
				change.index === undefined ? plan : { ...plan, selected: change.index },
				plan.id
			);
		case 'mark': {
			const { index, at } = change;
			const count = portionCount(plan);
			if (!validIndex(plan, index, count)) return library;
			const done = new Set(plan.done);
			if (done.has(index) === (at !== null)) return library;
			const completedAt = { ...plan.completedAt };
			if (at === null) {
				done.delete(index);
				delete completedAt[index];
			} else {
				done.add(index);
				completedAt[index] = at;
			}
			let next = 0;
			while (done.has(next)) next++;
			return replace({
				...plan,
				done: [...done],
				completedAt,
				selected: next === count ? index : next
			});
		}
	}
}
function validIndex(plan: Plan, index: number, count = portionCount(plan)) {
	return Number.isInteger(index) && index >= 0 && index < count;
}
