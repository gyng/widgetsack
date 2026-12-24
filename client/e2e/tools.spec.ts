import { test, expect } from '@playwright/test';
import { gotoStudio, openCatalog, watchConsole } from './helpers';

test('CLI template accepts a command without running it on insertion', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	await openCatalog(page);
	await page
		.getByRole('region', { name: 'Templates' })
		.getByRole('button', { name: 'Tools section' })
		.click();
	await page.getByRole('button', { name: 'Set up CLI Command', exact: true }).click();
	await page.getByRole('textbox', { name: 'CLI Command — Shell command' }).fill('Get-Date');
	await page.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	const setup = page.getByRole('button', { name: 'Set up CLI Command', exact: true });
	await expect(setup).toBeFocused();
	await setup.click();
	const command = page.getByRole('textbox', { name: 'CLI Command — Shell command' });
	await expect(command).toHaveValue('Get-Date');
	await expect(command).toBeFocused();
	await page.keyboard.press('Shift+Tab');
	await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(command).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(setup).toBeFocused();
	await setup.click();
	await page.getByRole('button', { name: 'Add to layout', exact: true }).click();
	await expect(page.locator('.world .np-command code')).toHaveText('Get-Date');
	await expect(page.locator('.world .np-command')).not.toContainText('Mock command output');
	expect(log.errors).toEqual([]);
	expect(log.mockWarns).toEqual([]);
});
