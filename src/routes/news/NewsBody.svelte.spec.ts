import { expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import NewsBody from './NewsBody.svelte';

it('renders structured release notes without embedding remote media, HTML or unsafe links', async () => {
	const screen = await render(NewsBody, {
		markdown: true,
		body: [
			'## Änderungen',
			'1. **Lesen** mit `Tabs`\n2. *Suchen*',
			'[Hilfe](https://akribos.de/help) [Login](https://name:password@example.org) [Script](javascript:alert(1))',
			'![Extern](https://example.org/a.png)',
			'<iframe src="https://example.org"></iframe>'
		].join('\n\n')
	});
	await expect.element(screen.getByRole('heading', { name: 'Änderungen' })).toBeVisible();
	expect(screen.container.querySelectorAll('ol li')).toHaveLength(2);
	expect(screen.container.querySelector('li strong')?.textContent).toBe('Lesen');
	expect(screen.container.querySelectorAll('img,iframe,script,object,video')).toHaveLength(0);
	expect(screen.getByRole('link').elements()).toHaveLength(1);
	await expect
		.element(screen.getByRole('link', { name: 'Hilfe' }))
		.toHaveAttribute('href', 'https://akribos.de/help');
});

it('preserves editorial plain text and makes only explicit HTTPS addresses clickable', async () => {
	const body = '**Ein Hinweis**\n<video> https://akribos.de/help. https://a:b@invalid.example.org';
	const screen = await render(NewsBody, { body, markdown: false });
	expect(screen.container.querySelector('p')?.textContent).toBe(body);
	expect(screen.container.querySelectorAll('video,strong')).toHaveLength(0);
	expect(screen.getByRole('link').elements()).toHaveLength(1);
	await expect.element(screen.getByRole('link')).toHaveAttribute('href', 'https://akribos.de/help');
});
