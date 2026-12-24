import { test, expect } from '@playwright/test';
import {
	addWidget,
	gotoStudio,
	navItem,
	openCatalog,
	openSection,
	studioPage,
	watchConsole
} from './helpers';

test('palette setup links open the matching integration', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	await addWidget(page, 'Clock');
	for (const name of ['Home Assistant', 'AI Provider']) {
		await openCatalog(page);
		await page.getByRole('button', { name: `${name} section`, exact: true }).click();
		await page.getByRole('button', { name: `Configure ${name}`, exact: true }).click();
		await expect(navItem(page, 'plugins')).toHaveAttribute('aria-current', 'page');
		await expect(
			studioPage(page).getByRole('button', { name: new RegExp(`^${name}`), expanded: true })
		).toBeVisible();
	}
	await page.screenshot({ path: 'test-results/palette-setup-icons.png' });
	expect(log.errors).toEqual([]);
	expect(log.mockWarns).toEqual([]);
});

test('built-in local preset loads onto the selected monitor and discovers hardware', async ({
	page
}) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	page.on('dialog', (dialog) => dialog.accept());
	await openSection(page, 'sacks');
	await expect(
		page.getByRole('button', { name: 'Delete saved layout Built-in: Local desktop (legacy)' })
	).toHaveCount(0);
	await page.getByRole('button', { name: 'Built-in: Local desktop (legacy)', exact: true }).click();
	await openSection(page, 'layouts');
	await page.getByRole('button', { name: 'Zoom to content', exact: true }).click();
	await expect(
		page.getByRole('img', { name: 'CPU per-core usage', exact: true }).first()
	).toBeVisible();
	await expect(page.locator('.np-monitorswitch').first()).toBeVisible();
	await expect(page.locator('.np-monitorswitch').first()).toContainText('DisplayPort');
	await expect(page.locator('.np-monitorswitch').first()).toContainText('HDMI');
	await page.screenshot({ path: 'test-results/local-desktop-preset.png' });
	expect(log.errors).toEqual([]);
	expect(log.mockWarns).toEqual([]);
});
