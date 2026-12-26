import { test, expect, type Locator } from '@playwright/test';
import {
	addWidget,
	gotoStudio,
	gotoStudioWithButton,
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
	const templates = list.getByRole('button', { name: 'Network section', exact: true });
	// Desktop has a widget of this name too.
	const group = list.getByRole('region', { name: 'Network', exact: true });
	const network = group.getByRole('button', { name: 'Network speed', exact: true });
	await expect(templates).toHaveAttribute('aria-expanded', 'false');
	await expect(network).toHaveCount(0);
	// A search looks inside closed groups too.
	const search = list.getByRole('searchbox');
	await search.fill('Network');
	await network.click();
	await expect(page.locator('.def-banner')).toContainText('Previewing Network speed');
	// The group is still showing what the search found: each row has its own actions.
	await group.getByRole('button', { name: 'More actions for Network speed', exact: true }).click();
	await group.getByRole('button', { name: 'Use Network speed template', exact: true }).click();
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
	await expect(page.locator('.widget.selected')).toHaveCount(1);
	await page.getByRole('button', { name: 'Undo', exact: true }).click();
	expect(beforeUndo).toBeGreaterThan(0);
	await expect(meters).toHaveCount(0);
});

test('Custom editing shows no other screens and keeps the definition banner clear', async ({
	page
}) => {
	await page.setViewportSize({ width: 1024, height: 768 });
	await page.goto('/?monitors=2');
	const picker = page.getByRole('combobox', { name: 'Monitor', exact: true });
	await expect(picker).toBeVisible();
	await openSection(page, 'widget-designer');
	await page.getByRole('button', { name: 'New custom widget', exact: true }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Create blank widget' }).click();
	await expect(page.locator('.def-banner')).toContainText('Editing');
	await expect(picker).toHaveCount(0);
	await expect(page.locator('.screen')).toHaveCount(0);
	const banner = (await page.locator('.def-banner').boundingBox())!;
	const top = (await page.locator('.st-top').boundingBox())!;
	const left = (await leftColumn(page).boundingBox())!;
	const right = (await properties(page).boundingBox())!;
	expect(banner.y).toBeGreaterThanOrEqual(top.y + top.height);
	expect(banner.x).toBeGreaterThanOrEqual(left.x + left.width);
	expect(banner.x + banner.width).toBeLessThanOrEqual(right.x);
});

test('the catalog remembers collapsed sections and keeps search visible', async ({ page }) => {
	await gotoStudio(page);
	const catalog = await openCatalog(page);
	const gauge = catalog.getByRole('button', { name: /^Gauge —/ });
	// Every group starts closed.
	await expect(gauge).toHaveCount(0);
	await catalog.getByRole('button', { name: 'Basics section', exact: true }).click();
	const section = catalog.getByRole('button', { name: 'Basics section', exact: true });
	await expect(section).toHaveAttribute('aria-expanded', 'true');
	await page.reload();
	await expect(page.locator('.canvas.studio.edit')).toBeVisible();
	await openCatalog(page);
	await expect(section).toHaveAttribute('aria-expanded', 'true');
	await section.click();
	await expect(section).toHaveAttribute('aria-expanded', 'false');
	await expect(gauge).toHaveCount(0);
	const search = catalog.getByLabel('Filter the add palette');
	await search.fill('Gauge');
	await expect(gauge).toBeVisible();
	await search.fill('');
	await expect(section).toHaveAttribute('aria-expanded', 'false');
	await expect(gauge).toHaveCount(0);
	await section.click();
	await expect(gauge).toBeVisible();
	// Ready-made groups start closed here.
	const whole = catalog.getByRole('button', { name: /^Whole desktop/ });
	await expect(whole).toHaveCount(0);
	await catalog.getByRole('button', { name: 'Desktop section', exact: true }).click();
	await expect(whole).toBeVisible();
	await page.setViewportSize({ width: 1280, height: 500 });
	await catalog
		.locator('.st-scroll')
		.first()
		.evaluate((el) => {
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
	const pane = await openCatalog(page);
	const previews = pane.getByRole('button', { name: 'Previews', exact: true });
	const clock = pane.getByRole('button', { name: /^Clock —/ }).last();
	for (const name of ['Time and tasks section', 'AI section', '3 more like AI Usage'])
		await pane.getByRole('button', { name, exact: true }).click();
	const grid = pane
		.getByRole('region', { name: 'Time and tasks', exact: true })
		.locator('.st-tiles');
	const columns = () =>
		grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
	await previews.click();
	await clock.scrollIntoViewIfNeeded();
	await expect(grid.locator('.st-specimen [data-preview]').first()).toBeVisible();
	expect(await columns()).toBe(1);
	const divider = (await page.locator('.pane-resize.right').boundingBox())!;
	await page.mouse.move(divider.x + divider.width / 2, divider.y + 100);
	await page.mouse.down();
	await page.mouse.move(900, divider.y + 100, { steps: 8 });
	await page.mouse.up();
	await expect.poll(columns).toBeGreaterThan(1);
	const tiles = grid.locator('> .st-tile');
	const first = (await tiles.first().boundingBox())!;
	const second = (await tiles.nth(1).boundingBox())!;
	expect(second.y).toBe(first.y);
	expect(Math.abs(first.width - second.width)).toBeLessThan(1);
	// The monitor keeps room.
	expect((await page.locator('.canvas.studio').boundingBox())!.width).toBeGreaterThanOrEqual(400);
	await page.reload();
	await openCatalog(page);
	await expect(previews).toHaveAttribute('aria-pressed', 'true');
	// Templates, with or without a setup form, use the same tiles.
	const templates = pane.getByRole('region', { name: 'AI', exact: true });
	// Samples are drawn as they come into view.
	await templates.scrollIntoViewIfNeeded();
	await expect(templates.locator('.st-specimen [data-preview]').first()).toBeVisible();
	const widths = await templates
		.locator('.st-tile')
		.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)));
	expect(new Set(widths).size).toBe(1);
	expect(widths[0]).toBeLessThan((await templates.boundingBox())!.width * 0.6);
	const chat = templates.locator('.st-tile').filter({ hasText: 'AI Chat' });
	expect((await chat.boundingBox())!.height).toBeLessThan(230);
	// Adding shows the new widget's settings. The catalog comes back as it was left.
	const clocks = page.locator('.world .widget[data-type="clock"]');
	const before = await clocks.count();
	await clock.click();
	await expect(clocks).toHaveCount(before + 1);
	await expect(pane.getByRole('heading', { level: 1 })).toHaveText('Clock');
	await page.keyboard.press('Escape');
	await clock.click();
	await expect(clocks).toHaveCount(before + 2);
	await expect(properties(page).getByRole('heading', { level: 1 })).toHaveText('Clock');
});

test('Templates and My widgets share the widgets’ card spacing in list and preview views', async ({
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
	for (const name of ['Time and tasks', 'Network', 'AI'])
		await pane.getByRole('button', { name: `${name} section`, exact: true }).click();
	for (const pressed of ['false', 'true']) {
		if (pressed === 'true') await previews.click();
		await expect(previews).toHaveAttribute('aria-pressed', pressed);
		const reference = await metrics(pane.getByRole('button', { name: /^Clock —/ }).last());
		// A template with a setup form, and a plugin's widget.
		for (const name of ['Set up Network speed', /^AI Chat —/])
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

test('a wide window has the details beside the list, and Revert asks in a dialog of its own', async ({
	page
}) => {
	await page.setViewportSize({ width: 1500, height: 900 });
	await gotoStudioWithButton(page);
	const box = async (what: Locator) => (await what.boundingBox())!;
	const details = page.locator('.st-right');
	const stage = page.locator('.canvas.studio');
	const [list, right, canvas] = [
		await box(page.locator('.st-list')),
		await box(details),
		await box(stage)
	];
	expect(right.x).toBeGreaterThanOrEqual(list.x + list.width);
	expect(canvas.x).toBeGreaterThanOrEqual(right.x + right.width - 1);
	// Its divider is on its right, so moving that to the right makes it wider.
	const divider = page.getByRole('separator', { name: /^Resize the details/ });
	await divider.press('ArrowRight');
	expect((await box(details)).width).toBe(right.width + 8);

	const widgets = page.locator('.world .widget');
	await expect(widgets).toHaveCount(2);
	await widgets.first().click();
	await page.keyboard.press('Delete');
	await expect(widgets).toHaveCount(1);
	await page.getByRole('button', { name: 'Revert', exact: true }).click();
	const ask = page.getByRole('dialog', { name: 'Discard all these changes?' });
	await expect(ask.getByRole('listitem').filter({ hasText: 'Removed' })).toHaveCount(1);
	await ask.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect(widgets).toHaveCount(1);
	await page.getByRole('button', { name: 'Revert', exact: true }).click();
	await ask.getByRole('button', { name: 'Discard changes', exact: true }).click();
	await expect(widgets).toHaveCount(2);
	await expect(page.locator('.st-status')).toHaveText('Saved');
	await expect(ask).toHaveCount(0);

	// The same list, only to look at, with a way to keep them.
	await widgets.first().click();
	await page.keyboard.press('Delete');
	await page.getByRole('button', { name: 'See changes', exact: true }).click();
	const see = page.getByRole('dialog', { name: 'Your changes' });
	await expect(see.getByRole('listitem').filter({ hasText: 'Removed' })).toHaveCount(1);
	await see.getByRole('button', { name: 'Keep changes', exact: true }).click();
	await expect(see).toHaveCount(0);
	await expect(page.locator('.st-status')).toHaveText(/saved/i);

	await page.setViewportSize({ width: 1200, height: 800 });
	await expect.poll(async () => (await box(details)).x).toBeGreaterThan(700);
});
