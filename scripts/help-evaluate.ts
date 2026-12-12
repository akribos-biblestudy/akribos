import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'vite';

const [command, filename] = process.argv.slice(2);
if (!['export', 'compare'].includes(command ?? '') || !filename) {
	console.error('pnpm help:evaluate export <Fragen.json> | compare <Entscheidungen.json>');
	process.exit(1);
}
const vite = await createServer({
	server: { middlewareMode: true, hmr: false },
	appType: 'custom',
	logLevel: 'error'
});
try {
	const { batch, compare } = await vite.ssrLoadModule('/scripts/help/benchmark.ts');
	if (command === 'export') {
		await writeFile(filename, JSON.stringify(batch(), null, 2) + '\n', { flag: 'wx' });
	} else {
		console.log(JSON.stringify(compare(JSON.parse(await readFile(filename, 'utf8'))), null, 2));
	}
} finally {
	await vite.close();
}
