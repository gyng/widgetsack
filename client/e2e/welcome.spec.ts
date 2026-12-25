import { expect, test } from '@playwright/test';
import { leftColumn, properties, watchConsole } from './helpers';

test('a new install picks a set, saves it, and is not asked again', async ({ page }) => {
	const log = watchConsole(page);
	const welcome = page.getByRole('complementary', { name: 'Welcome' });
	await page.goto('/?mockNewInstall');
	await expect(welcome).toBeVisible();
	// The welcome has its own Save, so there is only one.
	await expect(page.getByRole('button', { name: /^Save( and start)?$/ })).toHaveCount(1);
	await welcome.getByRole('button', { name: 'Work', exact: true }).click();
	await expect(page.locator('.world .widget[data-type="agenda"]')).toBeVisible();
	await welcome.getByRole('button', { name: 'Empty', exact: true }).click();
	await expect(page.locator('.world .widget')).toHaveCount(0);
	await welcome.getByRole('button', { name: 'Minimal', exact: true }).click();
	await expect(page.locator('.world .widget[data-type="history"]')).toBeVisible();

	await welcome.getByRole('button', { name: 'Save and start' }).click();
	await expect(welcome).toBeHidden();
	await page.reload();
	await expect(leftColumn(page)).toBeVisible();
	await expect(properties(page)).toBeVisible();
	await expect(welcome).toBeHidden();
	expect(log.errors).toEqual([]);
});

test('someone who updates without ever saving a layout keeps their widgets', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('_mediaStore', '{}'));
	await page.goto('/?mockNewInstall');
	await expect(page.locator('.world [data-w="earlier-button"]')).toBeVisible();
	await expect(properties(page)).toBeVisible();
	await expect(page.getByRole('complementary', { name: 'Welcome' })).toBeHidden();
});
