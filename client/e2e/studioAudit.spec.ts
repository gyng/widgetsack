import { test, expect } from '@playwright/test';
import {
	addWidget,
	gotoStudio,
	leftColumn,
	openCatalog,
	openGroup,
	openPart,
	openSection,
	watchConsole
} from './helpers';

test('the outline indents nested rows, and a widget sample keeps its text off its edges', async ({
	page
}) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	await openPart(leftColumn(page), 'Rows and columns');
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
	await openGroup(catalog, 'System');
	expect(await entries.count()).toBeGreaterThan(5);
	// The small sample beside the name is part of the row: it is what the pointer meets first here.
	const sample = catalog.locator('.st-thumb').first();
	await expect(sample).toHaveText(/CPU/);
	await expect(sample).toHaveCSS('opacity', '0.35');
	const box = (await sample.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await expect(sample).toHaveCSS('opacity', '1');
	const tooltip = page.getByRole('tooltip');
	await expect(tooltip).toBeVisible();
	const preview = (await tooltip.boundingBox())!;
	const text = (await tooltip.locator('.st-note').last().boundingBox())!;
	expect(text.x - preview.x).toBeGreaterThanOrEqual(12);
	expect(preview.y + preview.height - text.y - text.height).toBeGreaterThanOrEqual(12);
	await page.screenshot({ path: 'test-results/studio-outline-tooltip.png' });
	// A widget that fills its height has one in its sample.
	await openGroup(catalog, 'Time and tasks');
	await catalog.getByRole('button', { name: /^Calendar —/ }).hover();
	await expect(tooltip.locator('.calendar')).toBeVisible();
	expect((await tooltip.locator('.cal-grid').boundingBox())!.height).toBeGreaterThan(40);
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
