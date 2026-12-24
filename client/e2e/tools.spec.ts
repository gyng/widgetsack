import { test, expect } from '@playwright/test';
import { addWidget, gotoStudio, openCatalog, properties, watchConsole } from './helpers';

test('CLI Command takes a command without running it', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	const widget = await addWidget(page, 'CLI Command');
	const command = properties(page)
		.getByRole('textbox', { name: /command/i })
		.first();
	await command.fill('Get-Date');
	await command.blur();
	await expect(widget.locator('.np-command code')).toHaveText('Get-Date');
	await expect(widget.locator('.np-command')).not.toContainText('Mock command output');
	expect(log.errors).toEqual([]);
	expect(log.mockWarns).toEqual([]);
});

test('a template’s setup form keeps focus inside and gives it back', async ({ page }) => {
	await gotoStudio(page);
	const catalog = await openCatalog(page);
	await catalog.getByRole('button', { name: 'Network section', exact: true }).click();
	const setup = catalog.getByRole('button', { name: 'Set up Network speed', exact: true });
	await setup.click();
	const dialog = page.getByRole('dialog', { name: 'Set up Network speed' });
	const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true });
	const first = dialog.getByRole('combobox').first();
	await expect(first).toBeFocused();
	await page.keyboard.press('Shift+Tab');
	await expect(cancel).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(first).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	await expect(setup).toBeFocused();
	await setup.click();
	await cancel.click();
	await expect(setup).toBeFocused();
});
