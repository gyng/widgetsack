import { expect, test } from '@playwright/test';
import { gotoStudio, leftColumn, navItem, openSection, previewTemplate } from './helpers';

test('My widgets shows a sample tooltip on hover and focus, and dismisses it', async ({ page }) => {
	await gotoStudio(page);
	await openSection(page, 'widget-designer');
	const create = page.getByRole('button', { name: 'New custom widget', exact: true });
	const network = leftColumn(page).getByRole('button', { name: 'Network', exact: true });
	await expect(network).not.toHaveAttribute('title');
	await network.hover();
	const tooltip = page.getByRole('tooltip');
	await expect(tooltip.getByText('Network', { exact: true })).toBeVisible();
	await expect(tooltip.locator('.st-specimen')).toBeVisible();
	await expect(tooltip).toContainText('Click to preview');
	await expect(tooltip).toHaveCSS(
		'font-family',
		await create.evaluate((el) => getComputedStyle(el).fontFamily)
	);
	const bounds = (await tooltip.boundingBox())!;
	const row = (await network.boundingBox())!;
	expect(bounds.x).toBeGreaterThanOrEqual(row.x + row.width);
	expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize()!.width);
	await page.keyboard.press('Escape');
	await expect(tooltip).toHaveCount(0);
	await network.focus();
	await expect(tooltip).toBeVisible();
	await network.click();
	await expect(tooltip).toHaveCount(0);
	await expect(page.locator('.def-banner')).toContainText('Previewing Network');
});

test('navigation labels and bottom status geometry remain stable across Settings', async ({
	page
}) => {
	await gotoStudio(page);
	const settings = navItem(page, 'settings');
	const bar = page.locator('.st-bottom');
	const before = (await settings.boundingBox())!;
	const barBefore = await bar.boundingBox();
	const labels = await page.locator('.st-nav .st-item-name').all();
	expect(labels.length).toBeGreaterThan(1);
	for (const label of labels)
		expect(
			await label.evaluate((el) => el.scrollWidth <= el.clientWidth),
			(await label.textContent()) ?? ''
		).toBe(true);
	await openSection(page, 'settings');
	await expect(bar.getByRole('status')).toBeVisible();
	expect(await bar.boundingBox()).toEqual(barBefore);
	const after = (await settings.boundingBox())!;
	expect(after.y).toBe(before.y);
	expect(after.height).toBe(before.height);
});

test('My widgets shares catalog previews and remembers the card view', async ({ page }) => {
	await gotoStudio(page);
	await previewTemplate(page, 'Network');
	const list = leftColumn(page);
	await list.getByRole('button', { name: 'More actions for Network', exact: true }).click();
	await list.getByRole('button', { name: 'Use Network template', exact: true }).click();
	await list.getByRole('textbox', { name: 'Custom widget name' }).fill('Desk traffic');
	await page.keyboard.press('Tab');
	await page.locator('.def-banner').getByRole('button', { name: 'Done', exact: true }).click();
	const saved = list.getByRole('region', { name: 'Saved', exact: true });
	const entry = saved.getByRole('button', { name: 'Desk traffic', exact: true });
	const previews = list.getByRole('button', { name: 'Previews', exact: true });
	await entry.hover();
	await expect(page.getByRole('tooltip').getByText('Desk traffic', { exact: true })).toBeVisible();
	await previews.click();
	await expect(saved.locator('.st-specimen')).toBeVisible();
	const more = saved.getByRole('button', { name: 'More actions for Desk traffic', exact: true });
	await more.click();
	for (const action of ['Rename', 'Duplicate', 'Delete'])
		await expect(
			saved.getByRole('button', { name: `${action} Desk traffic`, exact: true })
		).toBeVisible();
	await more.click();
	await previews.click();
	await expect(saved.locator('.st-specimen')).toHaveCount(0);
	// In the list, a row is one compact line with its action centred on its name.
	await entry.hover();
	const name = (await entry.boundingBox())!;
	const action = (await more.boundingBox())!;
	expect(name.height).toBeLessThanOrEqual(36);
	expect(Math.abs(action.y + action.height / 2 - name.y - name.height / 2)).toBeLessThanOrEqual(1);
	await previews.click();
	await page.reload();
	await openSection(page, 'widget-designer');
	await expect(previews).toHaveAttribute('aria-pressed', 'true');
});
