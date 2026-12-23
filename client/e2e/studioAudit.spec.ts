import { test, expect } from '@playwright/test';
import {
	addWidget,
	gotoStudio,
	leftColumn,
	openCatalog,
	openPart,
	openSection,
	studioPage,
	watchConsole
} from './helpers';

test('the outline indents nested rows, and a widget sample keeps its text off its edges', async ({
	page
}) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	await openPart(leftColumn(page), 'Structure');
	await page.getByRole('button', { name: 'Add row', exact: true }).click();
	await addWidget(page, 'Clock');
	const tree = page.getByRole('tree', { name: 'Layout outline' });
	const nameX = async (level: number) => {
		const name = tree.locator(`[role="treeitem"][aria-level="${level}"] .st-item-name`).last();
		return (await name.boundingBox())!.x;
	};
	expect((await nameX(3)) - (await nameX(2))).toBe(16);

	const catalog = await openCatalog(page);
	const entries = catalog.locator('button[draggable="true"]');
	expect(await entries.count()).toBeGreaterThan(30);
	await entries.first().hover();
	const tooltip = page.getByRole('tooltip');
	await expect(tooltip).toBeVisible();
	const preview = (await tooltip.boundingBox())!;
	const text = (await tooltip.locator('.st-note').last().boundingBox())!;
	expect(text.x - preview.x).toBeGreaterThanOrEqual(12);
	expect(preview.y + preview.height - text.y - text.height).toBeGreaterThanOrEqual(12);
	await page.screenshot({ path: 'test-results/studio-outline-tooltip.png' });
	const monitor = page.getByRole('combobox', { name: 'Monitor', exact: true });
	expect((await monitor.boundingBox())!.width).toBeGreaterThanOrEqual(150);
	await expect(monitor).toContainText(/Current monitor|Mock/);
	await openSection(page, 'sensors');
	// Digits of equal width: a ticking value does not shift.
	const value = page.locator('.st-sensor-value').first();
	await expect(value).toBeVisible();
	await expect(value).toHaveCSS('font-variant-numeric', 'tabular-nums');
	expect(log.errors).toEqual([]);
	expect(log.mockWarns).toEqual([]);
});

test('plugins, packages and their input stay readable at normal and narrow widths', async ({
	page
}) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	await openSection(page, 'plugins');
	const panel = studioPage(page);
	const source = panel.getByLabel('Package source');
	await expect(source).toBeVisible();
	await page.evaluate(() => document.fonts.ready);
	await panel.screenshot({ path: 'test-results/studio-plugin-audit.png' });
	await expect(source).toHaveCSS('font-size', '14px');
	expect(await source.evaluate((node) => getComputedStyle(node).fontFamily)).toContain('Geist');
	expect((await source.boundingBox())!.height).toBeGreaterThanOrEqual(32);
	for (const width of [1280, 1024]) {
		await page.setViewportSize({ width, height: 768 });
		expect(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
		await expect(panel.getByText(/^None installed\./)).toBeVisible();
	}
	expect(log.errors).toEqual([]);
	expect(log.mockWarns).toEqual([]);
});
