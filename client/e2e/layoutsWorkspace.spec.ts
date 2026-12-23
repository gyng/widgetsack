import { test, expect, type Locator } from '@playwright/test';
import {
	addWidget,
	gotoStudio,
	leftColumn,
	openCatalog,
	openPart,
	openSection,
	properties
} from './helpers';

test('Custom templates become named reusable widgets and preserve browsing state', async ({
	page
}) => {
	await gotoStudio(page);
	await openSection(page, 'widget-designer');
	const list = leftColumn(page);
	const templates = list.getByRole('button', { name: 'Templates section', exact: true });
	const network = list.getByRole('button', { name: 'Network', exact: true });
	await templates.click();
	await expect(templates).toHaveAttribute('aria-expanded', 'false');
	await expect(network).toHaveCount(0);
	// A search looks inside closed groups too.
	const search = list.getByRole('searchbox');
	await search.fill('Network');
	await network.click();
	await expect(page.locator('.def-banner')).toContainText('Previewing Network');
	await list.getByRole('button', { name: 'More actions for Network', exact: true }).click();
	await list.getByRole('button', { name: 'Use Network template', exact: true }).click();
	const name = list.getByRole('textbox', { name: 'Custom widget name' });
	await name.fill('Desk traffic');
	await name.press('Tab');
	await expect(page.locator('.def-banner')).toContainText('Desk traffic');
	await page.locator('.def-banner').getByRole('button', { name: 'Done', exact: true }).click();
	await search.fill('');
	await expect(templates).toHaveAttribute('aria-expanded', 'false');
	await expect(list.getByRole('button', { name: 'Desk traffic', exact: true })).toBeVisible();
	const catalog = await openCatalog(page);
	await catalog.getByRole('button', { name: 'Desk traffic', exact: true }).click();
	const meters = page.locator('.widget[data-def]');
	const beforeUndo = await meters.count();
	await expect(page.locator('.widget.selected')).toHaveCount(4);
	await page.getByRole('button', { name: 'Undo', exact: true }).click();
	await expect(meters).toHaveCount(beforeUndo - 4);
});

test('Custom editing locks the monitor picker and keeps the definition banner clear', async ({
	page
}) => {
	await page.setViewportSize({ width: 1024, height: 768 });
	await gotoStudio(page);
	const picker = page.getByRole('combobox', { name: 'Monitor', exact: true });
	await expect(picker).toBeEnabled();
	await openSection(page, 'widget-designer');
	await page.getByRole('button', { name: 'New custom widget', exact: true }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Create blank widget' }).click();
	await expect(page.locator('.def-banner')).toContainText('Editing');
	await expect(picker).toBeDisabled();
	const banner = (await page.locator('.def-banner').boundingBox())!;
	const top = (await page.locator('.st-top').boundingBox())!;
	const left = (await leftColumn(page).boundingBox())!;
	const right = (await properties(page).boundingBox())!;
	expect(banner.y).toBeGreaterThanOrEqual(top.y + top.height);
	expect(banner.x).toBeGreaterThanOrEqual(left.x + left.width);
	expect(banner.x + banner.width).toBeLessThanOrEqual(right.x);
});

test('compact Layouts keeps canvas tools and properties visible', async ({ page }) => {
	await page.setViewportSize({ width: 980, height: 680 });
	await gotoStudio(page);
	const tools = page.locator('.st-bottom');
	await expect(tools.getByRole('button', { name: 'Fit', exact: true })).toBeVisible();
	expect(await tools.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
	await expect(properties(page)).toHaveAccessibleName('Properties');
	const left = (await leftColumn(page).boundingBox())!;
	expect((await properties(page).boundingBox())!.x - left.x - left.width).toBeGreaterThanOrEqual(
		380
	);
	await tools.getByRole('button', { name: 'Canvas options' }).click();
	const grids = page.getByRole('checkbox', { name: 'Into grids', exact: true });
	await expect(grids).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(grids).not.toBeVisible();
});

test('catalog stays docked, remembers collapsed sections and keeps search visible', async ({
	page
}) => {
	await gotoStudio(page);
	const catalog = await openCatalog(page);
	const gauge = catalog.getByRole('button', { name: /^Gauge —/ });
	const heading = catalog
		.getByRole('region')
		.filter({ has: page.getByRole('button', { name: /^Gauge —/ }) })
		.getByRole('button', { name: / section$/ });
	const label = (await heading.getAttribute('aria-label'))!;
	const section = catalog.getByRole('button', { name: label, exact: true });
	await expect(section).toHaveAttribute('aria-expanded', 'true');
	await section.click();
	await expect(section).toHaveAttribute('aria-expanded', 'false');
	await expect(gauge).toHaveCount(0);
	await page.reload();
	await expect(page.locator('.canvas.studio.edit')).toBeVisible();
	await openCatalog(page);
	await expect(section).toHaveAttribute('aria-expanded', 'false');
	const search = catalog.getByLabel('Filter the add palette');
	await search.fill('Gauge');
	await expect(gauge).toBeVisible();
	await search.fill('');
	await expect(section).toHaveAttribute('aria-expanded', 'false');
	await expect(gauge).toHaveCount(0);
	await section.click();
	await expect(gauge).toBeVisible();
	// The long template list starts folded here.
	const compact = catalog.getByRole('button', { name: /^AI Usage · Compact quotas/ });
	await expect(compact).toHaveCount(0);
	await catalog.getByRole('button', { name: 'Templates section', exact: true }).click();
	await expect(compact).toBeVisible();
	await catalog.locator('.st-scroll').evaluate((el) => {
		el.scrollTop = 250;
	});
	expect(await catalog.locator('.st-scroll').evaluate((el) => el.scrollTop)).toBe(250);
	await expect(search).toBeInViewport({ ratio: 1 });
});

test('properties keep content first and the rest in sections without losing field edits', async ({
	page
}) => {
	await gotoStudio(page);
	await addWidget(page, 'AI Usage');
	const panel = properties(page);
	const width = panel.getByLabel('w', { exact: true });
	const layout = panel.getByRole('combobox', { name: 'layout', exact: true });
	const json = panel.getByLabel('Node JSON');
	// The widget's own settings come first; everything rarer waits in a closed section.
	await expect(panel.getByRole('group', { name: 'Codex', exact: true })).toBeVisible();
	await expect(panel.getByLabel('Codex usage command')).toHaveCount(0);
	await expect(layout).toHaveCount(0);
	await expect(json).toHaveCount(0);
	await openPart(panel, 'Appearance');
	await expect(layout).toBeVisible();
	await width.fill('432');
	const position = panel.getByRole('button', { name: /^Position\b/ });
	await position.click();
	await expect(width).toHaveCount(0);
	await position.click();
	await expect(width).toHaveValue('432');
	await openPart(panel, 'Code');
	await expect(json).toHaveValue(/"w": 432/);
});

test('preview tiles use a wider column, remember their view and keep insertion repeatable', async ({
	page
}) => {
	await page.setViewportSize({ width: 1600, height: 1000 });
	await gotoStudio(page);
	// The first-run tip hangs below the monitor picker, where the widened column will be.
	await page.getByRole('button', { name: 'Dismiss monitor tip', exact: true }).click();
	const pane = await openCatalog(page);
	const previews = pane.getByRole('button', { name: 'Previews', exact: true });
	const clock = pane.getByRole('button', { name: /^Clock —/ });
	const grid = pane
		.getByRole('region')
		.filter({ has: page.getByRole('button', { name: /^Clock —/ }) })
		.locator('.st-tiles');
	const columns = () =>
		grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
	await previews.click();
	await clock.scrollIntoViewIfNeeded();
	await expect(grid.locator('.st-specimen [data-preview]').first()).toBeVisible();
	expect(await columns()).toBe(1);
	const divider = (await page.locator('.pane-resize.left').boundingBox())!;
	await page.mouse.move(divider.x + divider.width / 2, divider.y + 100);
	await page.mouse.down();
	await page.mouse.move(700, divider.y + 100, { steps: 8 });
	await page.mouse.up();
	await expect.poll(columns).toBeGreaterThan(1);
	const tiles = grid.locator('> .st-tile');
	const first = (await tiles.first().boundingBox())!;
	const second = (await tiles.nth(1).boundingBox())!;
	expect(second.y).toBe(first.y);
	expect(Math.abs(first.width - second.width)).toBeLessThan(1);
	const left = (await pane.boundingBox())!;
	expect((await properties(page).boundingBox())!.x - left.x - left.width).toBeGreaterThanOrEqual(
		400
	);
	await page.reload();
	await openCatalog(page);
	await expect(previews).toHaveAttribute('aria-pressed', 'true');
	// Templates, with or without a setup form, use the same tiles.
	await pane.getByRole('button', { name: 'Templates section', exact: true }).click();
	const templates = pane.getByRole('region', { name: 'Templates', exact: true });
	await expect(templates.locator('.st-specimen [data-preview]').first()).toBeVisible();
	const widths = await templates
		.locator('.st-tile')
		.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)));
	expect(new Set(widths).size).toBe(1);
	expect(widths[0]).toBeLessThan((await templates.boundingBox())!.width * 0.6);
	const chat = templates.locator('.st-tile').filter({ hasText: 'AI Chat' });
	expect((await chat.boundingBox())!.height).toBeLessThan(230);
	// Adding keeps the catalog open, so the same widget can be added again.
	const clocks = page.locator('.world .widget[data-type="clock"]');
	const before = await clocks.count();
	await clock.click();
	await expect(clocks).toHaveCount(before + 1);
	await clock.click();
	await expect(clocks).toHaveCount(before + 2);
	await expect(properties(page).getByRole('heading', { level: 1 })).toHaveText('Clock');
});

test('Layout shows one monitor picker, whose menu fits the window', async ({ page }) => {
	await page.setViewportSize({ width: 980, height: 680 });
	await gotoStudio(page);
	const picker = page.getByRole('combobox', { name: /monitor/i });
	await expect(picker).toHaveCount(1);
	await expect(picker).toContainText('Mock-1920');

	await picker.click();
	const menu = page.locator('.np-select-menu:visible');
	const bounds = await menu.boundingBox();
	expect(bounds!.x).toBeGreaterThanOrEqual(0);
	expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(980);
	expect(await menu.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
	await expect(menu.getByRole('option').first()).toContainText('1920×1080');
});

test('Templates and My widgets share the Widgets card spacing in list and preview views', async ({
	page
}) => {
	const def = {
		id: 'desk-clock',
		name: 'Desk clock with a deliberately long reusable widget name',
		size: { w: 240, h: 80 },
		child: {
			id: 'clock',
			unit: { id: 'clock', type: 'clock', rect: { x: 0, y: 0, w: 240, h: 80 }, config: {} }
		}
	};
	await page.goto(
		'/?mockLayout=' +
			encodeURIComponent(
				JSON.stringify({
					version: 2,
					monitors: { default: { root: { id: 'root', kind: 'col', children: [] }, floating: [] } },
					library: { version: 1, defs: [def] }
				})
			)
	);
	const pane = await openCatalog(page);
	await pane.getByRole('button', { name: 'Templates section', exact: true }).click();
	const metrics = (button: Locator) =>
		button.evaluate((el) => {
			const style = getComputedStyle(el);
			return {
				padding: style.padding,
				font: style.fontSize,
				line: style.lineHeight,
				align: style.textAlign,
				width: el.parentElement!.getBoundingClientRect().width
			};
		});
	const previews = pane.getByRole('button', { name: 'Previews', exact: true });
	for (const pressed of ['false', 'true']) {
		if (pressed === 'true') await previews.click();
		await expect(previews).toHaveAttribute('aria-pressed', pressed);
		const reference = await metrics(pane.getByRole('button', { name: /^Clock —/ }));
		// One template with a setup form, one without.
		for (const name of ['Set up Network', /^AI Chat/])
			expect(await metrics(pane.getByRole('button', { name }).first())).toEqual(reference);
		const saved = pane.getByRole('region', { name: 'My widgets', exact: true });
		expect(await metrics(saved.getByRole('button', { name: def.name, exact: true }))).toEqual(
			reference
		);
		// The long name is cut short inside its row instead of widening the column.
		expect(await pane.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
		const more = saved.getByRole('button', { name: `More actions for ${def.name}`, exact: true });
		await more.click();
		await expect(
			saved.getByRole('button', { name: `Delete ${def.name} from My widgets` })
		).toBeVisible();
		await more.click();
	}
});
