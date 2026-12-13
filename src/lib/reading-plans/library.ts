import { writable } from 'svelte/store';
import { portionCount, valid, type Plan, type PlanSpec } from './model';
import { applyChange, emptyLibrary, type Change, type Library } from './sync';
type Local = Library & {
	sync?: { client: string; after: number; revision: number | null; pending: Change[] };
};
const temporary = new Map<string, Local>();
const keyFor = (owner: string | null) => 'akribos:leseplan-probe:1:' + (owner ?? 'gast');
const randomId = () =>
	Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) =>
		n.toString(16).padStart(8, '0')
	).join('');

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

function read(key: string): Local {
	if (typeof window === 'undefined') return emptyLibrary();
	const fallback = temporary.get(key);
	if (fallback) return fallback;
	try {
		const raw = window.localStorage.getItem(key);
		if (!raw) return emptyLibrary();
		const data: Local = JSON.parse(raw);
		const plans = data.plans.map(restorePlan).filter((p) => p !== null);
		const active = plans.some((p) => p.id === data.active) ? data.active : (plans[0]?.id ?? null);
		return { plans, active, sync: data.sync };
	} catch {
		return emptyLibrary();
	}
}

function save(key: string, local: Local) {
	try {
		window.localStorage.setItem(key, JSON.stringify(local));
		temporary.delete(key);
	} catch {
		temporary.set(key, local);
	}
	window.dispatchEvent(new Event(key));
}

function imports(library: Library): Change[] {
	const plans = [...library.plans].sort(
		(a, b) => Number(b.id === library.active) - Number(a.id === library.active)
	);
	return plans.map((plan) => ({ kind: 'add', plan, imported: true }));
}

// The Reader may display several Bible panes. Share one refresh loop per account.
const shelves = new Map<string, ReturnType<typeof createShelf>>();
export function planLibrary(owner: string | null) {
	if (!owner || typeof window === 'undefined') return createShelf(owner);
	let shelf = shelves.get(owner);
	if (!shelf) {
		shelf = createShelf(owner);
		shelves.set(owner, shelf);
	}
	return shelf;
}

function createShelf(owner: string | null) {
	const key = keyFor(owner);
	const guestKey = keyFor(null);
	const guestCount = writable(0);
	const status = writable<'local' | 'pending' | 'synced' | 'offline' | 'memory'>(
		owner ? 'pending' : 'local'
	);
	let mounted = false;
	let running = false;
	let requested = false;

	// Serialize short read/modify/write sections across tabs. Never hold a lock
	// across a network request, so offline edits stay responsive.
	function locked<T>(fn: () => T): Promise<T> {
		return owner && mounted && navigator.locks
			? navigator.locks.request(key, fn)
			: Promise.resolve(fn());
	}
	function initialize() {
		const local = read(key);
		if (owner && !local.sync) {
			local.sync = { client: randomId(), after: 0, revision: null, pending: imports(local) };
			save(key, local);
		}
		return local;
	}

	async function refresh() {
		if (!owner || !mounted) return;
		requested = true;
		if (running) return;
		running = true;
		try {
			while (requested && mounted) {
				requested = false;
				const { sync } = await locked(initialize);
				if (!sync) return;
				const { client, after, revision, pending } = sync;
				// A legacy plan can include the full history of 1,189 chapters.
				const add = pending.findIndex((c) => c.kind === 'add');
				const changes = pending.slice(0, add === 0 ? 1 : add > 0 ? Math.min(add, 64) : 64);
				const response: Response = await fetch('/api/reading-plans', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					cache: 'no-store',
					redirect: 'error',
					signal: AbortSignal.timeout(20000),
					body: JSON.stringify({ owner, client, after, revision, changes })
				});
				if (!response.ok) throw new Error('sync');
				const result: { owner: string; revision: number; through: number; library?: Library } =
					await response.json();
				if (
					result.owner !== owner ||
					!Number.isSafeInteger(result.revision) ||
					!Number.isSafeInteger(result.through) ||
					result.through < after + changes.length
				)
					throw new Error('account');
				await locked(() => {
					const latest = read(key);
					const state = latest.sync;
					if (
						!state ||
						state.client !== client ||
						state.after !== after ||
						(state.revision ?? -1) > result.revision
					)
						return;
					if (result.library) {
						if (
							result.through > after + state.pending.length ||
							!Array.isArray(result.library.plans)
						)
							throw new Error('out of sequence');
						const rest = state.pending.slice(result.through - after);
						const library = rest.reduce(applyChange, result.library);
						save(key, {
							...library,
							sync: { client, after: result.through, revision: result.revision, pending: rest }
						});
						if (rest.length) requested = true;
					} else if (changes.length || revision !== result.revision)
						throw new Error('missing data');
					status.set(temporary.has(key) ? 'memory' : requested ? 'pending' : 'synced');
				});
			}
		} catch {
			status.set(temporary.has(key) ? 'memory' : 'offline');
		} finally {
			running = false;
		}
	}

	const value = writable<Library>(emptyLibrary(), (set) => {
		if (typeof window === 'undefined') return;
		mounted = true;
		function show() {
			const { plans, active } = read(key);
			set({ plans, active });
			if (owner) guestCount.set(read(guestKey).plans.length);
		}
		function stored(event: StorageEvent) {
			if (event.key === key || event.key === guestKey || event.key === null) show();
		}
		function resume() {
			if (!document.hidden) void refresh();
		}
		window.addEventListener('storage', stored);
		window.addEventListener(key, show);
		show();
		if (!owner)
			return () => {
				mounted = false;
				window.removeEventListener('storage', stored);
				window.removeEventListener(key, show);
			};
		window.addEventListener(guestKey, show);
		window.addEventListener('online', resume);
		window.addEventListener('focus', resume);
		document.addEventListener('visibilitychange', resume);
		const timer = window.setInterval(resume, 45000);
		queueMicrotask(resume);
		return () => {
			mounted = false;
			window.clearInterval(timer);
			window.removeEventListener('storage', stored);
			window.removeEventListener(key, show);
			window.removeEventListener(guestKey, show);
			window.removeEventListener('online', resume);
			window.removeEventListener('focus', resume);
			document.removeEventListener('visibilitychange', resume);
		};
	});

	function change(edit: (local: Library) => Change[], takeGuest = false) {
		void locked(() => {
			const local = initialize();
			const changes = edit(local);
			if (!changes.length) return;
			const library = changes.reduce(applyChange, local);
			local.sync?.pending.push(...changes);
			save(key, { ...library, sync: local.sync });
			if (takeGuest && !temporary.has(key)) save(guestKey, emptyLibrary());
			if (owner) status.set(temporary.has(key) ? 'memory' : 'pending');
		}).then(refresh);
	}
	return {
		subscribe: value.subscribe,
		status,
		guestCount,
		refresh,
		takeGuest() {
			if (owner) change(() => imports(read(guestKey)), true);
		},
		add(spec: PlanSpec) {
			if (!valid(spec)) return;
			const plan = {
				...spec,
				name: spec.name.trim(),
				id: randomId(),
				done: [],
				completedAt: {},
				selected: 0
			};
			change(() => [{ kind: 'add', plan }]);
		},
		select(id: string, index?: number) {
			change((library) =>
				library.active === id && index === undefined ? [] : [{ kind: 'select', id, index }]
			);
		},
		mark(id: string, index: number) {
			change(({ plans }) => {
				const p = plans.find((p) => p.id === id);
				if (!p || !Number.isInteger(index) || index < 0 || index >= portionCount(p)) return [];
				return [
					{ kind: 'mark', id, index, at: p.done.includes(index) ? null : new Date().toISOString() }
				];
			});
		},
		pause(id: string, paused: boolean) {
			change(() => [{ kind: 'pause', id, paused }]);
		},
		remove(id: string) {
			change(() => [{ kind: 'remove', id }]);
		}
	};
}
