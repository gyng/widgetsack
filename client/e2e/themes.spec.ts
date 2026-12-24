import { expect, test, type Page } from '@playwright/test';
import { addWidget, gotoStudio, openSection, studioPage, watchConsole } from './helpers';

async function choose(page: Page, label: string, option: string) {
	await page.getByRole('combobox', { name: label, exact: true }).click();
	await page.getByRole('option', { name: option, exact: true }).click();
}
/** Theme edits reach the page a render later, so wait for the value. */
const expectToken = (page: Page, name: string) =>
	expect.poll(() =>
		page.evaluate((key) => getComputedStyle(document.documentElement).getPropertyValue(key), name)
	);

test('a theme paints its card, the whole studio and widgets without a colour of their own', async ({
	page
}) => {
	await gotoStudio(page);
	await addWidget(page, 'Analog Clock');
	await openSection(page, 'themes');
	const panel = studioPage(page);
	for (const name of ['Classic', 'Dark'])
		await expect(panel.getByRole('heading', { name, exact: true })).toBeVisible();
	const surface = (name: string) =>
		panel
			.getByRole('button', { name, exact: true })
			.locator('..')
			.evaluate((el) => getComputedStyle(el).backgroundColor);
	expect(await surface('Dracula')).toBe('rgb(40, 42, 54)');
	expect(await surface('Original')).not.toBe('rgb(40, 42, 54)');

	/** The summed channels: light is high, dark is low. */
	const brightness = (selector: string) => () =>
		page
			.locator(selector)
			.first()
			.evaluate((el) =>
				getComputedStyle(el)
					.backgroundColor.match(/[\d.]+/g)!
					.slice(0, 3)
					.reduce((sum, channel) => sum + Number(channel), 0)
			);
	const chrome = brightness('.app.studio');
	const hand = brightness('.np-clock-hour');
	expect(await chrome()).toBeLessThan(200);
	expect(await hand()).toBeGreaterThan(500);
	await page.getByRole('button', { name: 'Solarized Light', exact: true }).click();
	await expect.poll(chrome).toBeGreaterThan(500);
	await expect.poll(hand).toBeLessThan(400);
});

test('simple options restyle any theme and reach the widgets', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	const value = (await addWidget(page, 'Text')).locator('.value');
	await openSection(page, 'themes');
	// An option that only some themes have.
	await expect(page.getByRole('combobox', { name: 'Persistence' })).toHaveCount(0);

	await choose(page, 'Font', 'Geist Pixel');
	await choose(page, 'Pixel shape', 'Circle');
	await expectToken(page, '--np-font-shape').toBe('20');
	await page.getByRole('slider', { name: 'Blend shapes' }).fill('30');
	await expectToken(page, '--np-font-shape').toBe('30');

	await choose(page, 'Colors', 'Nord');
	await expectToken(page, '--ui-bg').toBe('#2e3440');
	await choose(page, 'Style', 'Vector');
	await choose(page, 'Persistence', 'Long');
	await expectToken(page, '--scope-fade').toBe('2s');
	await expectToken(page, '--ui-bg').toBe('#2e3440'); // the palette survives a new style

	await choose(page, 'Font', 'DIN');
	await expectToken(page, '--np-font-display').not.toContain('Pixel');
	await choose(page, 'Font weight', 'Bold');
	await choose(page, 'Font width', 'Condensed');
	await openSection(page, 'layouts');
	await expect(value).toHaveCSS('font-weight', '700');
	await expect(value).toHaveCSS('font-stretch', '75%');
	await openSection(page, 'themes');
	await choose(page, 'Font weight', 'From theme');
	// Geist varies in weight only.
	await choose(page, 'Font', 'Geist');
	await expect(page.getByRole('combobox', { name: 'Font width', exact: true })).toHaveCount(0);
	await expect(page.getByRole('combobox', { name: 'Font weight', exact: true })).toBeVisible();
	expect(log.errors).toEqual([]);
});

test('the theme editor keeps the keyboard, and asks before it discards edits', async ({ page }) => {
	await gotoStudio(page);
	await openSection(page, 'themes');
	const create = page.getByRole('button', { name: 'New theme', exact: true });
	const dialog = page.getByRole('dialog', { name: 'Theme editor' });
	await create.click();
	// Seeded with the default tokens.
	await expect(dialog.locator('.te-css')).toContainText('--np-accent');
	// Untouched, Escape just closes.
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);

	await create.click();
	const name = dialog.getByLabel('Name', { exact: true });
	const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true });
	// Focus stays inside: back from the first control is the last one.
	await name.focus();
	await page.keyboard.press('Shift+Tab');
	await expect(cancel).toBeFocused();

	// Escape closes the suggestions first.
	const suggestions = page.locator('.cm-tooltip-autocomplete');
	await dialog.locator('.te-css .cm-content').click();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.type('.a { col');
	await expect(suggestions).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(suggestions).toHaveCount(0);
	await expect(dialog).toBeVisible();

	let asked = '';
	page.once('dialog', (d) => {
		asked = d.message();
		void d.dismiss();
	});
	await name.press('Escape');
	await expect(dialog).toBeVisible();
	expect(asked).toContain('Discard theme edits?');
	page.once('dialog', (d) => void d.accept());
	await cancel.click();
	await expect(dialog).toHaveCount(0);
});
