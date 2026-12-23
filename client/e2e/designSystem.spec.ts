import { test, expect } from '@playwright/test';
import { addWidget, gotoStudio, watchConsole, openSection } from './helpers';

test('Studio uses readable local typography while widget theme fonts remain independent', async ({
	page
}) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	const widget = await addWidget(page, 'Bar');
	await page.evaluate(() => document.fonts.ready);
	const inspector = page.locator('.inspector.docked');
	await expect(inspector).toHaveCSS('font-size', '14px');
	await expect(inspector).toHaveCSS('line-height', '20px');
	expect(await inspector.evaluate((node) => getComputedStyle(node).fontFamily)).toContain('Geist');
	expect(
		await page.evaluate(() =>
			Array.from(document.fonts).some(
				(font) => font.family.includes('Geist') && font.status === 'loaded'
			)
		)
	).toBe(true);

	expect(
		await page
			.locator('.inspector textarea.cfg-expr')
			.first()
			.evaluate((node) => getComputedStyle(node).fontFamily)
	).toContain('Consolas');
	await page.locator('.inspector').getByRole('tab', { name: 'Appearance', exact: true }).click();
	const control = page.getByRole('combobox', { name: 'orientation' });
	expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(32);
	// Picking a widget theme changes the widget's font, never the Studio's.
	const widgetFont = () =>
		widget.evaluate((node) => getComputedStyle(node).getPropertyValue('--np-font'));
	expect(await widgetFont()).toContain('Geist');
	await openSection(page, 'themes');
	await page.locator('.theme-row', { hasText: 'Original' }).click();
	await expect.poll(widgetFont).toContain('Bahnschrift');
	await expect(page.locator('.studio-bar')).toHaveCSS('font-family', /Geist/);
	await openSection(page, 'layouts');
	await widget.click();
	await page.locator('.inspector').getByRole('tab', { name: 'Appearance', exact: true }).click();
	for (const width of [1280, 1024]) {
		await page.setViewportSize({ width, height: 960 });
		expect(await control.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
		await openSection(page, 'settings');
		await expect(page.getByRole('button', { name: 'About', exact: true })).toBeVisible();
		await openSection(page, 'layouts');
		await page.locator('.inspector').getByRole('tab', { name: 'Appearance', exact: true }).click();
	}
	await page.evaluate(() => {
		document.documentElement.style.zoom = '1.25';
	});
	const zoomed = await control.boundingBox();
	expect(zoomed!.height).toBeGreaterThanOrEqual(40);
	expect(zoomed!.x + zoomed!.width).toBeLessThanOrEqual(1024);
	await page.evaluate(() => {
		document.documentElement.style.zoom = '';
	});
	expect(log.errors).toEqual([]);
});

test('select boxes look like controls at rest: an outline and a chevron', async ({ page }) => {
	await gotoStudio(page);
	const shared = page.locator('.outline .np-select-trigger, .studio-bar .np-select-trigger');
	await expect(shared).toHaveCount(2); // the title bar's theme and the left column's monitor
	for (const trigger of await shared.all()) {
		await expect(trigger.locator('.np-select-caret svg')).toBeVisible();
		await expect(trigger).toHaveCSS('border-top-width', '1px');
		// Drawn, not a transparent placeholder that only appears on hover.
		await expect(trigger).not.toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
	}
	await openSection(page, 'background');
	const native = page.locator('.rail-panel select').first();
	await expect(native).toHaveCSS('appearance', 'none');
	expect(await native.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('gradient');
});
