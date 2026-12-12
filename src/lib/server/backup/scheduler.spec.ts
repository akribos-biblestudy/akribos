import { afterEach, expect, it, vi } from 'vitest';
import type { Database } from '../db/client.ts';
import { startBackupScheduler, stopBackupScheduler } from './scheduler.ts';

const readSettings = vi.hoisted(() => vi.fn(async () => ({ s3: { enabled: false } })));
vi.mock('./settings.ts', () => ({ readBackupSettings: readSettings }));
vi.mock('./jobs.ts', () => ({}));

afterEach(() => {
	stopBackupScheduler();
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.clearAllMocks();
});

it.each([
	['https://dev.akribos.de', 0],
	['https://akribos.de', 1],
	['https://dev.akribos.de.example.org', 1]
] as const)('uses the backup schedule for %s with %i active timers', async (origin, count) => {
	vi.stubEnv('ORIGIN', origin);
	vi.useFakeTimers();
	const db = {} as Database;
	startBackupScheduler(db);
	startBackupScheduler(db);
	expect(vi.getTimerCount()).toBe(count);
	await vi.advanceTimersByTimeAsync(60_000);
	expect(readSettings).toHaveBeenCalledTimes(count);
	stopBackupScheduler();
	expect(vi.getTimerCount()).toBe(0);
});
