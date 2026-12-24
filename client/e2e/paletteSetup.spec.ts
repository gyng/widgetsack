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

test('setup links open their integration, and a preset fills the monitor', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	page.on('dialog', (dialog) => dialog.accept());
	await test.step('setup links', async () => {
		await addWidget(page, 'Clock');
		for (const [name, action] of [
			['Home Assistant', 'Configure Home Assistant'],
			['AI Provider', 'Set up provider']
		]) {
			const catalog = await openCatalog(page);
			// Closed until asked for; AI has widgets that need no provider, so it is open.
			if (name === 'Home Assistant')
				await catalog.getByRole('button', { name: `${name} section`, exact: true }).click();
			await catalog.getByRole('button', { name: action, exact: true }).click();
			await expect(navItem(page, 'plugins')).toHaveAttribute('aria-current', 'page');
			await expect(
				studioPage(page).getByRole('button', { name: new RegExp(`^${name}`), expanded: true })
			).toBeVisible();
		}
	});
	await test.step('local preset', async () => {
		await openSection(page, 'sacks');
		await expect(
			page.getByRole('button', { name: 'Delete saved layout Local desktop (legacy)' })
		).toHaveCount(0);
		await page
			.getByRole('button', { name: 'Local desktop (legacy) Built in', exact: true })
			.click();
		await openSection(page, 'layouts');
		await page.getByRole('button', { name: 'Zoom to content', exact: true }).click();
		await expect(
			page.getByRole('img', { name: 'CPU per-core usage', exact: true }).first()
		).toBeVisible();
		await expect(page.locator('.np-monitorswitch').first()).toBeVisible();
		await expect(page.locator('.np-monitorswitch').first()).toContainText('DisplayPort');
		await expect(page.locator('.np-monitorswitch').first()).toContainText('HDMI');
	});
	expect(log.errors).toEqual([]);
	expect(log.mockWarns).toEqual([]);
});
