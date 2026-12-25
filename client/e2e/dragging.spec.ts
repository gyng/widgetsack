import { expect, test, type Locator, type Page } from '@playwright/test';
import { addWidget, gotoStudio, leftColumn, openCatalog, openGroup } from './helpers';

const middle = async (locator: Locator) => {
	const box = (await locator.boundingBox())!;
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const hint = (page: Page) => page.locator('.drag-hint');

test('dragging says where it lands: Escape puts it back, a grid cell takes it', async ({
	page
}) => {
	await gotoStudio(page);
	await test.step('Escape', async () => {
		const clock = await addWidget(page, 'Clock');
		const before = (await clock.boundingBox())!;
		const from = await middle(clock);
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(from.x + 90, from.y + 60, { steps: 5 });
		await expect(hint(page)).toBeVisible();
		await page.keyboard.press('Escape');
		await page.mouse.up();
		await expect(hint(page)).toBeHidden();
		await expect(clock).toHaveClass(/selected/);
		// It springs back, so wait for it to settle.
		await expect
			.poll(async () => Math.round((await clock.boundingBox())!.x))
			.toBe(Math.round(before.x));
	});
	await test.step('catalog to cell', async () => {
		await leftColumn(page).getByRole('button', { name: 'Rows and columns' }).click();
		await leftColumn(page).getByRole('button', { name: 'Add grid', exact: true }).click();
		const catalog = await openCatalog(page);
		const to = await middle(page.locator('.canvas .cbound').last());
		const gauge = page.locator('.world .widget[data-type="gauge"]');
		const count = await gauge.count();
		const entry = catalog.getByRole('button', { name: /^Gauge —/ });
		await openGroup(catalog, 'Basics');
		await entry.scrollIntoViewIfNeeded();
		const from = await middle(entry);
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(from.x + 20, from.y + 5, { steps: 3 });
		await page.mouse.move(to.x, to.y, { steps: 4 });
		// The browser can skip a move while a drag starts; a hand never holds the pointer this still.
		await expect(async () => {
			await page.mouse.move(to.x + 1, to.y);
			await page.mouse.move(to.x, to.y);
			await expect(hint(page)).toContainText(/cell/i, { timeout: 500 });
		}).toPass();
		await page.mouse.up();
		await expect(gauge).toHaveCount(count + 1);
		await expect(page.locator('.world .widget.flow[data-type="gauge"]')).toHaveCount(1);
	});
});

test('arranging: an even gap, side by side, arrow keys, and a group opened by double-click', async ({
	page
}) => {
	const widget = (id: string, y: number, extra: object, type = 'text') => ({
		id,
		unit: { id, type, rect: { x: 48, y, w: 300, h: 120 }, config: { label: id } },
		...extra
	});
	const inside = {
		id: 'parts',
		kind: 'col',
		children: [widget('Top', 0, { basis: 60 }), widget('Bottom', 0, { basis: 60 })]
	};
	const panel = {
		id: 'panel',
		unit: {
			id: 'panel',
			kind: 'group',
			name: 'Panel',
			size: { w: 300, h: 120 },
			config: { x: 900, y: 48 },
			child: inside
		}
	};
	const main = {
		id: 'root',
		kind: 'col',
		children: [widget('One', 0, {}, 'bar'), widget('Two', 0, {}, 'gauge')]
	};
	const layout = {
		version: 2,
		monitors: {
			default: { root: main, floating: [widget('Loose', 600, {}), widget('Low', 850, {}), panel] }
		}
	};
	await page.goto(`/?mockLayout=${encodeURIComponent(JSON.stringify(layout))}`);
	await expect(page.locator('.canvas.studio.edit')).toBeVisible();
	const at = (id: string) =>
		page.locator(`.world [data-w="${id}"], .world [data-id="${id}"][data-group]`).first();
	const box = async (id: string) => (await at(id).boundingBox())!;
	const names = page.locator('.st-left [role=treeitem] .st-item-name');
	const carry = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(from.x + 10, from.y + 10, { steps: 3 });
		await page.mouse.move(to.x, to.y, { steps: 5 });
	};

	await test.step('an even gap below a neighbour, said in words', async () => {
		const loose = await box('Loose');
		const zoom = loose.width / 300;
		const from = await middle(at('panel'));
		await carry(from, { x: loose.x + loose.width / 2, y: loose.y - (60 + 20) * zoom });
		// Loose and Low are 130 px apart, too far to be a gap that is kept, so it is the usual one.
		await expect(hint(page)).toContainText('Floating, 24 px above Loose');
		await page.mouse.up();
		await expect
			.poll(async () => {
				const moved = await box('panel');
				return Math.round((loose.y - moved.y - moved.height) / zoom);
			})
			.toBe(24);
	});
	await test.step('two side by side, and in order by arrow key', async () => {
		const one = await box('One');
		const two = await box('Two');
		await carry(await middle(at('Two')), { x: one.x + one.width - 4, y: one.y + one.height / 2 });
		await expect(hint(page)).toContainText('Side by side, right of One');
		await page.mouse.up();
		await expect(names.filter({ hasText: 'Row' })).toHaveCount(1);
		await expect.poll(async () => (await box('Two')).y).toBe((await box('One')).y);
		// A bar has no height of its own to give a row, and a gauge would take any.
		for (const [id, was] of [['One', one] as const, ['Two', two] as const])
			await expect.poll(async () => Math.abs((await box(id)).height - was.height)).toBeLessThan(2);
		await page.keyboard.press('ArrowLeft');
		await expect.poll(async () => (await box('Two')).x < (await box('One')).x).toBe(true);
	});
	await test.step('a group opens on the part that was double-clicked', async () => {
		const part = await middle(at('panel/Bottom'));
		await page.mouse.dblclick(part.x, part.y);
		const banner = page.locator('.def-banner');
		await expect(banner).toContainText('Editing Panel');
		await expect(at('Bottom')).toHaveClass(/selected/);
		await page.keyboard.press('ArrowUp');
		await expect(names.nth(1)).toHaveText('Bottom');
		await page.keyboard.press('Escape');
		await expect(page.locator('.world .selected')).toHaveCount(0);
		await page.keyboard.press('Escape');
		await expect(banner).toHaveCount(0);
		await expect(at('panel')).toHaveClass(/selected/);
		await expect
			.poll(async () => (await box('panel/Bottom')).y < (await box('panel/Top')).y)
			.toBe(true);
		await page.getByRole('button', { name: 'Undo', exact: true }).click();
		await expect
			.poll(async () => (await box('panel/Bottom')).y > (await box('panel/Top')).y)
			.toBe(true);
	});
});

test('copy, cut and paste land on free places, and the menu offers them too', async ({ page }) => {
	await gotoStudio(page);
	const clock = await addWidget(page, 'Clock');
	const clocks = page.locator('.world .widget[data-type="clock"]');
	const before = await clocks.count();
	const at = (await clock.boundingBox())!;
	await clock.click();
	await page.keyboard.press('Control+c');
	await page.keyboard.press('Control+v');
	await expect(clocks).toHaveCount(before + 1);
	const copy = (await page.locator('.world .widget.selected').boundingBox())!;
	const apart =
		copy.x >= at.x + at.width ||
		copy.x + copy.width <= at.x ||
		copy.y >= at.y + at.height ||
		copy.y + copy.height <= at.y;
	expect(apart).toBe(true);
	await page.locator('.world .widget.selected').click({ button: 'right' });
	await page.getByRole('menuitem', { name: 'Cut', exact: true }).click();
	await expect(clocks).toHaveCount(before);
	await page.keyboard.press('Control+v');
	await expect(clocks).toHaveCount(before + 1);
});

test('grid mode: widgets keep to cells, swap, resize by cells, and can go free again', async ({
	page
}) => {
	await gotoStudio(page);
	const mode = (name: string) =>
		page.getByRole('group', { name: 'Arrange widgets' }).getByRole('button', { name });
	await mode('Grid').click();
	await expect(mode('Grid')).toHaveAttribute('aria-pressed', 'true');
	await expect(page.locator('.cell-grid')).toBeVisible();
	await addWidget(page, 'Gauge');
	await addWidget(page, 'Gauge');
	const gauges = page.locator('.world .widget[data-type=gauge]');
	const place = async (i: number) => {
		const { x, y, width, height } = (await gauges.nth(i).boundingBox())!;
		return [x, y, width, height].map(Math.round).join();
	};
	const [first, second] = [await place(0), await place(1)];
	expect(first).not.toBe(second);
	const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(to.x, to.y, { steps: 6 });
	};
	await test.step('swap', async () => {
		await drag(await middle(gauges.nth(0)), await middle(gauges.nth(1)));
		await expect(hint(page)).toHaveText(/^Swaps with/);
		await expect(page.locator('.cell-grid.near')).toBeAttached();
		await page.mouse.up();
		await expect(page.locator('.cell-grid.ripple')).toBeAttached();
		await expect(page.locator('.cell-grid.ripple')).toHaveCount(0);
		await expect.poll(() => place(0)).toBe(second);
		await expect.poll(() => place(1)).toBe(first);
	});
	await test.step('resize', async () => {
		const handle = await middle(page.locator('.world .widget.selected > .handle.se'));
		await drag(handle, { x: handle.x, y: handle.y + 60 });
		await expect(hint(page)).toHaveText('1 × 2 cells');
		await page.mouse.up();
	});
	await test.step('flow lines them up, and free leaves them there', async () => {
		await mode('Flow').click();
		await expect(page.locator('.world [data-id^="flow-"]').first()).toBeVisible();
		// They slide there first.
		await page.waitForFunction(() =>
			document.getAnimations().every((animation) => animation.playState !== 'running')
		);
		const before = await place(0);
		await mode('Free').click();
		await expect(page.locator('.world [data-id^="flow-"]')).toHaveCount(0);
		await expect(page.locator('.cell-grid')).toBeHidden();
		await expect.poll(() => place(0)).toBe(before);
	});
});

test('dragging outside the monitor moves the view, and keeps what is selected', async ({
	page
}) => {
	await gotoStudio(page);
	await addWidget(page, 'Gauge');
	const chosen = page.locator('.world .widget.selected');
	await expect(chosen).toHaveCount(1);
	const canvas = (await page.locator('.canvas.studio').boundingBox())!;
	const frame = page.locator('.monitor-frame');
	const before = (await frame.boundingBox())!;
	const from = { x: canvas.x + canvas.width / 2, y: canvas.y + 30 };
	expect(from.y).toBeLessThan(before.y);
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(from.x + 60, from.y + 40, { steps: 5 });
	await expect(page.locator('.marquee')).toHaveCount(0);
	await expect.poll(async () => Math.round((await frame.boundingBox())!.x - before.x)).toBe(60);
	await page.waitForTimeout(100); // held still, so it isn't thrown
	await page.mouse.up();
	await expect(chosen).toHaveCount(1);
	await page.mouse.click(from.x, from.y);
	await expect(chosen).toHaveCount(0);
});
