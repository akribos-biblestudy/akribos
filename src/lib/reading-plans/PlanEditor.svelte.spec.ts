import { page } from 'vitest/browser';
import { expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { indexOfChapter } from './model';
import PlanEditor from './PlanEditor.svelte';

it.each([390, 1280])('keeps passage and weekday choices independent at %ipx', async (width) => {
	await page.viewport(width, 1000);
	const onstart = vi.fn();
	const screen = await render(PlanEditor, { initial: null, onstart });
	const templates = screen.getByRole('group', { name: 'Neuen Leseplan erstellen' });
	const cards = templates.getByRole('button').elements();
	expect(cards.map((card) => card.getAttribute('aria-label'))).toEqual([
		'Die ganze Bibel',
		'Neues Testament',
		'Altes Testament',
		'Eigene Auswahl'
	]);
	expect(new Set(cards.map((card) => card.getBoundingClientRect().top)).size).toBe(
		width === 390 ? 2 : 1
	);
	const custom = templates.getByRole('button', { name: 'Eigene Auswahl' });
	await screen.getByRole('button', { name: 'Sonntag' }).click();
	await custom.click();
	await expect
		.element(
			screen
				.getByRole('group', { name: 'Rhythmus' })
				.getByRole('button', { name: 'Eigene Auswahl' })
		)
		.toHaveAttribute('aria-pressed', 'true');
	await expect.element(screen.getByLabelText('Von Buch')).toHaveValue('43');
	await expect.element(screen.getByLabelText('Bis Buch')).toHaveValue('43');
	await expect.element(screen.getByLabelText('Startkapitel')).toHaveValue(1);
	await expect.element(screen.getByLabelText('Endkapitel')).toHaveValue(21);
	await screen.getByLabelText('Von Buch').selectOptions('40');
	await screen.getByLabelText('Bis Buch').selectOptions('66');
	await expect.element(custom).toHaveAttribute('aria-pressed', 'true');
	await expect
		.element(templates.getByRole('button', { name: 'Neues Testament' }))
		.toHaveAttribute('aria-pressed', 'false');
	await screen.getByRole('button', { name: 'Plan starten' }).click();
	expect(onstart).toHaveBeenCalledWith(
		expect.objectContaining({
			name: 'Mein Leseplan',
			from: indexOfChapter(40, 1),
			to: indexOfChapter(66, 22),
			amount: 7,
			unit: 'Tage',
			weekdays: [1, 2, 3, 4, 5, 6]
		})
	);
});
