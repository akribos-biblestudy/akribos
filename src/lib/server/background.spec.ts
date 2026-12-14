import { expect, it, vi } from 'vitest';
import { drainBackground, trackBackground } from './background.ts';

it('waits for database work launched by the last tick, even if a sibling fails', async () => {
	const tick = Promise.withResolvers<void>();
	const job = Promise.withResolvers<void>();
	const close = vi.fn();
	trackBackground(tick.promise.then(() => trackBackground(job.promise)));
	trackBackground(Promise.reject(new Error('failed task')));
	const shutdown = drainBackground().then(close);
	tick.resolve();
	await new Promise<void>((done) => setImmediate(done));
	expect(close).not.toHaveBeenCalled();
	job.resolve();
	await shutdown;
	expect(close).toHaveBeenCalledOnce();
	await drainBackground();
});
