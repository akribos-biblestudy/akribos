import { readFile } from 'node:fs/promises';
import { sql } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { isRestoreInProgress } from '$lib/server/backup/jobs';
import { hasDeployHeadroom } from '$lib/server/deploy-readiness';

export const prerender = false;

// Only disclose a yes/no decision. A busy host is no reason to restart a healthy app.
export async function GET() {
	const result = (status: number) =>
		new Response(null, { status, headers: { 'cache-control': 'no-store' } });
	try {
		if (isRestoreInProgress()) return result(503);
		const [meminfo, memory, io] = await Promise.all([
			readFile('/proc/meminfo', 'utf8'),
			readFile('/proc/pressure/memory', 'utf8'),
			readFile('/proc/pressure/io', 'utf8')
		]);
		if (!hasDeployHeadroom(meminfo, memory, io)) return result(503);
		const [jobs] = await getDb().execute(sql`
			select exists(select 1 from import_jobs where state in ('queued', 'running'))
				or exists(select 1 from backup_jobs where state in ('queued', 'running')) as busy
		`);
		return result(jobs?.busy === false ? 204 : 503);
	} catch {
		return result(503);
	}
}
