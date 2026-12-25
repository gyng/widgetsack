import { expect, test } from '@playwright/test';
import { gotoStudio, openCatalog, properties, watchConsole } from './helpers';

test('Desktop groups are ready to add, split where they are, and unlink', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	const catalog = await openCatalog(page);
	const readings = page.locator('.world .np-readings');
	const count = await readings.count();
	await catalog.getByRole('button', { name: 'Desktop section', exact: true }).click();
	await catalog.getByRole('button', { name: /^System readings — / }).click();
	await expect(readings).toHaveCount(count + 1);
	await openCatalog(page);
	await catalog.getByRole('button', { name: /^Whole desktop — / }).click();
	await expect(readings).toHaveCount(count + 2);
	await expect(page.locator('.world [data-type="monitorswitch"]')).toHaveCount(1);
	const right = properties(page);
	const menu = async (name: string) => {
		await right.getByRole('button', { name: /^More/ }).first().click();
		await page.getByRole('menuitem', { name, exact: true }).click();
	};
	// The date, as wide as its widget: the time beside the dial is as wide as its text.
	const date = page.locator('.world [data-type="clock"]').last();
	await expect(right.getByLabel('x', { exact: true })).toBeVisible();
	const before = (await date.boundingBox())!;
	await menu('Ungroup');
	await expect(right.getByRole('heading', { level: 1 })).toHaveText('5 selected');
	// To the pixel; the zoomed canvas rounds the rest.
	const after = (await date.boundingBox())!;
	expect(after.x).toBeCloseTo(before.x, 1);
	expect(after.y).toBeCloseTo(before.y, 1);
	expect(after.width).toBeCloseTo(before.width, 1);
	await page.getByRole('button', { name: 'Undo', exact: true }).click();
	await page.mouse.click(before.x + before.width / 2, before.y + before.height / 2);
	await expect(right.getByRole('textbox', { name: 'Name' })).toHaveValue('Whole desktop');

	await menu('Save to My widgets');
	await menu('Unlink');
	// It can be saved again, as it is no longer a copy of the saved one.
	await right.getByRole('button', { name: /^More/ }).first().click();
	await expect(page.getByRole('menuitem', { name: 'Save to My widgets' })).toBeVisible();
	await expect(page.getByRole('menuitem', { name: 'Edit shared widget' })).toHaveCount(0);
	expect(log.errors).toEqual([]);
});
