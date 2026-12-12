import { expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import akribosLicense from '../../../data/fonts/akribos-text/OFL.txt?raw';
import hebrewLicense from '../../../data/fonts/pdf/OFL-Noto-Sans-Hebrew.txt?raw';
import '../layout.css';
import Impressum from './+page.svelte';

it('shows both complete font notices on a narrow screen', async () => {
	await page.viewport(360, 800);
	const screen = await render(Impressum);
	for (const [name, license] of [
		['Akribos Text', akribosLicense],
		['Noto Sans Hebrew', hebrewLicense]
	] as const) {
		await screen.getByText(name, { exact: true }).click();
		await expect.element(screen.getByText(license, { exact: true })).toBeVisible();
		expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
	}
});
