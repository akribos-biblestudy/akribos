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
	const {
		batch,
		compare,
		HELP_MODEL: model,
		HELP_PROFILE: profile
	} = await vite.ssrLoadModule('/scripts/help/benchmark.ts');
	if (command === 'export') {
		await writeFile(filename, JSON.stringify({ model, profile, cases: batch() }, null, 2) + '\n', {
			flag: 'wx'
		});
	} else {
		const input = JSON.parse(await readFile(filename, 'utf8'));
		if (input.model !== model || input.profile !== profile)
			throw new Error('Das Modell oder Anfrageprofil passt nicht zu diesem Vergleich.');
		const result = compare(input.decisions);
		console.log(
			JSON.stringify(
				{ ...result, model, ...(result.benefit ? { approval: profile } : {}) },
				null,
				2
			)
		);
	}
} finally {
	await vite.close();
}
