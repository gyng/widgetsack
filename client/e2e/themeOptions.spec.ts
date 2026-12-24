import { expect, test, type Page } from '@playwright/test';
import { addWidget, gotoStudio, openSection, studioPage, watchConsole } from './helpers';

const world = (page: Page) => page.locator('.world');
const preview = (page: Page) => page.locator('.st-preview');
const arc = (page: Page) => preview(page).locator('.np-gauge .arc[data-part="fill"]').first();
async function choose(page: Page, label: string, option: string) {
	await page.getByRole('combobox', { name: label, exact: true }).click();
	await page.getByRole('option', { name: option, exact: true }).click();
}
const token = (page: Page, name: string) =>
	page.evaluate((key) => getComputedStyle(document.documentElement).getPropertyValue(key), name);
/** Theme edits reach the page a render later, so wait for the value. */
const expectToken = (page: Page, name: string) => expect.poll(() => token(page, name));

test('simple options restyle any theme, and a theme adds its own', async ({ page }) => {
	await gotoStudio(page);
	await openSection(page, 'themes');
	await expect(page.getByRole('combobox', { name: 'Persistence' })).toHaveCount(0);

	await choose(page, 'Font', 'Geist Pixel');
	await choose(page, 'Font variant', 'Circle');
	await expectToken(page, '--np-font-display').toContain('Geist Pixel Circle');
	await choose(page, 'Colors', 'Nord');
	await expectToken(page, '--ui-bg').toBe('#2e3440');
	const nord = '#2e3440';

	await choose(page, 'Style', 'Vector');
	await choose(page, 'Persistence', 'Long');
	await expectToken(page, '--scope-fade').toBe('2s');
	await expectToken(page, '--ui-bg').toBe(nord); // the palette survives a new style

	await choose(page, 'Font', 'From theme');
	await expectToken(page, '--np-font-display').not.toContain('Pixel');
});

test('a shader theme draws the widgets when WebGL2 works', async ({ page }) => {
	await gotoStudio(page);
	const able = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
	test.skip(!able, 'this browser has no WebGL2');
	await openSection(page, 'themes');
	await choose(page, 'Style', 'Vector (GPU)');
	await expect(preview(page)).toHaveAttribute('data-shader', 'scope');
	await expect(arc(page)).toHaveCSS('opacity', '0');
	await choose(page, 'Style', 'Hairline');
	await expect(preview(page)).not.toHaveAttribute('data-shader');
	await expect(arc(page)).toHaveCSS('opacity', '1');
	await choose(page, 'Style', 'Overdrive (GPU)');
	await openSection(page, 'layouts');
	await expect(world(page)).toHaveAttribute('data-shader', 'overdrive');
});

test('without WebGL2 a shader theme shows its plain look', async ({ page }) => {
	await page.addInitScript(() => {
		const real = HTMLCanvasElement.prototype.getContext;
		HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: never[]) {
			return (args[0] as string) === 'webgl2'
				? null
				: (real as (...a: never[]) => never).apply(this, args);
		} as typeof real;
	});
	await gotoStudio(page);
	await openSection(page, 'themes');
	await studioPage(page).getByRole('button', { name: 'Overdrive GPU Always moving' }).click();
	await expect(preview(page).locator('.shader-layer')).toBeAttached();
	await expect(preview(page)).not.toHaveAttribute('data-shader');
	await expect(arc(page)).toHaveCSS('opacity', '1');
});

test('weight and width follow the font, and reach the widgets', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	const value = (await addWidget(page, 'Text')).locator('.value');
	await openSection(page, 'themes');
	const pick = (name: string, option: string) => choose(page, name, option);
	await pick('Font', 'DIN');
	await pick('Font weight', 'Bold');
	await pick('Font width', 'Condensed');
	await openSection(page, 'layouts');
	await expect(value).toHaveCSS('font-weight', '700');
	await expect(value).toHaveCSS('font-stretch', '75%');
	await openSection(page, 'themes');
	await pick('Font weight', 'From theme');
	// Geist varies in weight only.
	await pick('Font', 'Geist');
	await expect(page.getByRole('combobox', { name: 'Font width', exact: true })).toHaveCount(0);
	await expect(page.getByRole('combobox', { name: 'Font weight', exact: true })).toBeVisible();
	expect(log.errors).toEqual([]);
});
