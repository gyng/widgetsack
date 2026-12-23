import { test, expect } from '@playwright/test';
import { gotoStudio, openSection, studioPage } from './helpers';

test('On desktop is opt-in and survives a Studio reload', async ({ page }) => {
	await gotoStudio(page);
	await openSection(page, 'settings');
	const layer = studioPage(page).getByRole('combobox', { name: 'Widget layer', exact: true });
	await expect(layer).toHaveText('Below windows');
	await expect(studioPage(page)).toContainText('Show Desktop hides the widgets.');
	await layer.click();
	await page.getByRole('option', { name: 'On desktop', exact: true }).click();
	await expect(layer).toHaveText('On desktop');
	await expect(studioPage(page)).toContainText('Show Desktop keeps the widgets visible');
	expect(
		await page.evaluate(
			() => JSON.parse(localStorage.getItem('widgetsack.overlay.prefs')!).overlayLayer
		)
	).toBe('desktop');
	await page.reload();
	await expect(page.locator('.canvas.studio.edit')).toBeVisible();
	await openSection(page, 'settings');
	await expect(layer).toHaveText('On desktop');
});
