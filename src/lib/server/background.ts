// Work started outside an HTTP request can still need the database after
// adapter-node has drained the server, including jobs started by the last tick.
const running = new Set<Promise<unknown>>();

export function trackBackground(task: Promise<unknown>): void {
	running.add(task);
	const remove = () => running.delete(task);
	void task.then(remove, remove);
}

export async function drainBackground(): Promise<void> {
	while (running.size) await Promise.allSettled([...running]);
}
