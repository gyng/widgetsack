import { expect, test } from '@playwright/test';
import { gotoStudio, openCatalog, watchConsole } from './helpers';

test('the Desktop groups are ready to add, one at a time or together', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	const catalog = await openCatalog(page);
	const readings = page.locator('.world .np-readings');
	const before = await readings.count();
	await catalog.getByRole('button', { name: 'Desktop section', exact: true }).click();
	await catalog.getByRole('button', { name: /^System readings — / }).click();
	await expect(readings).toHaveCount(before + 1);
	await catalog.getByRole('button', { name: /^Whole desktop — / }).click();
	await expect(readings).toHaveCount(before + 2);
	await expect(page.locator('.world [data-type="monitorswitch"]')).toHaveCount(1);
	expect(log.errors).toEqual([]);
});
