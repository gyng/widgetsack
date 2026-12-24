import { test, expect, type Page } from '@playwright/test';
import { addWidget, gotoStudio, properties } from './helpers';

// The QuickJS formula engine, end-to-end in a real browser: typing an expression into the properties
// re-renders the on-canvas meter. This proves the WASM sandbox instantiates and the override pipeline
// reaches the meter — neither of which a happy-dom unit test exercises. Engine init is async, so we
// rely on Playwright's auto-retrying expect. Formulas must be CONSTANT (no live sensors under the mock).

/** The widget's first formula field; it must be open. */
const formula = (page: Page) => properties(page).locator('textarea').first();

test('formulas run in the sandbox and reach the meter', async ({ page }) => {
	await gotoStudio(page);
	await test.step('Text: a template, and a missing sensor', async () => {
		const text = await addWidget(page, 'Text');
		const value = text.locator('[data-part="value"]');
		await properties(page).getByRole('button', { name: 'Formula for value' }).click();

		await formula(page).fill('sum {1 + 1}');
		await expect(value).toHaveText('sum 2');

		// An expression referencing an absent sensor resolves to the em-dash, NOT a crash or the raw {…}.
		await formula(page).fill('x {nope.bad}');
		await expect(value).toContainText('x');
		await expect(value).not.toContainText('nope');
	});
	await test.step('Gauge: a constant needs no sensor', async () => {
		const gauge = await addWidget(page, 'Gauge');
		const value = gauge.locator('[data-part="value"]');
		await properties(page).getByRole('button', { name: 'Formula for value' }).click();
		await expect(value, 'starts as the null placeholder').toContainText('–');

		await formula(page).fill('1 + 1');
		await expect(value, 'constant formula resolves to 2').toContainText('2');
	});
	await test.step('the hint lists the sensors and marks the unknown one', async () => {
		await formula(page).fill('cpu.total + nope.bad');

		const refs = properties(page).locator('[data-refs]').first();
		await expect(refs).toContainText('cpu.total');
		await expect(refs.locator('[data-unknown]'), 'unknown sensor id is flagged').toContainText(
			'nope'
		);
	});
});
