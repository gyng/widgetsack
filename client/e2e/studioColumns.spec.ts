import { expect, test } from '@playwright/test';
import { addWidget, gotoStudio, leftColumn, openCatalog, openPart, properties } from './helpers';

test('Add inside opens the catalog aimed at the selected row', async ({ page }) => {
	await gotoStudio(page);
	await openPart(leftColumn(page), 'Structure');
	await page.getByRole('button', { name: 'Add row', exact: true }).click();
	await properties(page).getByRole('button', { name: 'Add inside', exact: true }).click();
	const search = leftColumn(page).getByLabel('Filter the add palette');
	await expect(search).toBeFocused();
	await expect(leftColumn(page)).toContainText(/Adding (in)?to/i);
});

test('a section shortcut closes the catalog, as the navigation does', async ({ page }) => {
	await gotoStudio(page);
	const left = await openCatalog(page);
	// Section shortcuts are for the page, not for a text field.
	await left.getByLabel('Filter the add palette').blur();
	await page.keyboard.press('Control+3');
	await expect(page.getByRole('heading', { name: 'Themes', level: 1 })).toBeVisible();
	await expect(left.getByLabel('Filter the add palette')).toHaveCount(0);
	// A full page has no widget list; back on the canvas it is the list, not the catalog.
	const tree = left.getByRole('tree', { name: 'Layout outline' });
	await expect(tree).toHaveCount(0);
	await page.keyboard.press('Control+1');
	await expect(tree).toBeVisible();
});

test('a template preview offers nothing that edits it', async ({ page }) => {
	await gotoStudio(page);
	const catalog = await openCatalog(page);
	await catalog.getByRole('button', { name: /^Templates/ }).click();
	await catalog
		.getByRole('button', { name: /^(More|Options)/ })
		.first()
		.click();
	await page
		.getByRole('button', { name: /Preview/ })
		.last()
		.click();
	await expect(page.locator('.def-banner')).toContainText('Previewing');
	await expect(leftColumn(page)).toContainText('Read-only');
	await expect(
		leftColumn(page).getByRole('button', { name: 'Add widget', exact: true })
	).toHaveCount(0);
	await expect(leftColumn(page).getByRole('tree')).toHaveCount(0);
});

test('Escape closes the Dropping menu and keeps the selection', async ({ page }) => {
	await gotoStudio(page);
	const clock = await addWidget(page, 'Clock');
	await page.getByRole('button', { name: 'Canvas options' }).click();
	const option = page.getByRole('checkbox', { name: 'Into grids', exact: true });
	await expect(option).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(option).toBeHidden();
	await expect(clock).toHaveClass(/selected/);
});

test('a small window still announces the save state', async ({ page }) => {
	await page.setViewportSize({ width: 1000, height: 700 });
	await gotoStudio(page);
	await addWidget(page, 'Clock');
	await expect(page.locator('.st-bottom').getByRole('status')).toContainText('until you save');
});
