/** Dev image entry point, called as the node user before the HTTP listener starts. */
import { spawn } from 'node:child_process';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import postgres from 'postgres';

const databaseName = 'akribos_dev';
const bibles = [
	{ id: 'LUTH1912', file: 'data/bibles/GER_LUTH1912.xml' },
	{ id: 'ELB1905STR', file: 'data/bibles/GER_ELB1905_STRONG.xml' }
];

function run(script: string, ...args: string[]) {
	return new Promise<void>((resolve, reject) => {
		// CLI errors can include connection details. Only log the bootstrap step and public work ID.
		const child = spawn(process.execPath, [script, ...args], { stdio: 'ignore' });
		child.on('error', () => reject(new Error('CLI could not start')));
		child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('CLI failed'))));
	});
}

async function initialize() {
	const url = process.env.DATABASE_URL;
	if (process.env.ORIGIN !== 'https://dev.akribos.de' || !url) {
		throw new Error('Dev origin and database configuration required');
	}
	let target: URL;
	try {
		target = new URL(url);
	} catch {
		throw new Error('Invalid dev database URL');
	}
	if (
		!['postgres:', 'postgresql:'].includes(target.protocol) ||
		target.pathname !== '/' + databaseName
	) {
		throw new Error('Dev database name required');
	}
	const client = postgres(url, { max: 1, max_lifetime: 0, onnotice: () => {} });
	try {
		const lock = await client.reserve();
		try {
			const [actual] = await lock`select current_database() as name`;
			if (actual?.name !== databaseName) throw new Error('Connected database is not akribos_dev');
			// A second dev container waits before either its migration or its fixture check.
			await lock`select pg_advisory_lock(1634429299, 1)`;
			console.log('Dev bootstrap: migrating akribos_dev');
			await run('scripts/migrate.ts');
			const pending = join(
				process.env.UPLOAD_DIR ?? '/app/var/uploads',
				'.dev-bible-refresh-pending'
			);
			let interrupted = false;
			try {
				await readFile(pending);
				interrupted = true;
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
			}
			let imported = false;
			for (const { id, file } of bibles) {
				const rows = await lock`select 1 from resources where id = ${id}`;
				if (rows.length) continue;
				console.log('Dev bootstrap: importing ' + id);
				await writeFile(pending, '', { mode: 0o600 });
				await run('scripts/import.ts', '--id', id, file);
				imported = true;
			}
			if (interrupted && !imported) {
				// Bible rows commit atomically before the CLI refreshes its three derived views.
				console.log('Dev bootstrap: completing the interrupted statistics refresh');
				await lock`refresh materialized view strong_stats`;
				await lock`refresh materialized view strong_glosses`;
				await lock`refresh materialized view search_terms`;
			}
			if (imported || interrupted) await unlink(pending);
		} finally {
			// Closing this one connection releases its session advisory lock.
			lock.release();
		}
	} finally {
		await client.end();
	}
}

try {
	await initialize();
	console.log('Dev bootstrap complete');
} catch {
	console.error(
		'Dev bootstrap stopped. Check the dev origin, database, migrations and bundled Bible files.'
	);
	process.exitCode = 1;
}
