import { expect, test, type Page } from '@playwright/test';

// Several monitors: they stand side by side, one is open, and widgets go from one to another.
const root = { id: 'root', kind: 'col', children: [] };
const text = (id: string, x: number, y: number) => ({
	id,
	unit: { id, type: 'text', rect: { x, y, w: 400, h: 120 }, config: { label: id } }
});
const LAYOUT = {
	version: 2,
	themeLock: false,
	monitors: {
		default: { root, floating: [text('one', 200, 200)] },
		'Mock-side': { root, floating: [text('two', 900, 600)], theme: 'builtin:synthwave' },
		'Mock-laptop': { mode: 'free', root, floating: [] }
	}
};
async function open(page: Page, monitors = 2) {
	const query = new URLSearchParams({
		mockLayout: JSON.stringify(LAYOUT),
		monitors: String(monitors)
	});
	await page.goto(`/?${query}`);
	await expect(page.locator('.screen-lit')).toBeVisible();
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const picker = (page: Page) => page.getByRole('combobox', { name: 'Monitor', exact: true });
const lit = async (page: Page) => (await page.locator('.screen-lit').boundingBox())!;
/** The view has come to rest. */
const settled = async (page: Page) => {
	let was = '';
	await expect
		.poll(async () => {
			const now = JSON.stringify(await lit(page));
			const still = now === was;
			was = now;
			return still;
		})
		.toBe(true);
};
const inScreen = (page: Page, key: string, id: string) =>
	page.locator(`[data-screen="${key}"] [data-w="${id}"]`);
const inOpen = (page: Page, id: string) => page.locator(`.canvas > .world [data-w="${id}"]`);

test('shows every screen, and opens the one that is clicked or chosen', async ({ page }) => {
	await open(page);
	await expect(inOpen(page, 'one')).toBeVisible();
	await expect(inScreen(page, 'Mock-side', 'two')).toBeAttached();
	await button(page, 'All screens').click();
	await settled(page);
	const side = button(page, 'Edit Mock-side');
	const [a, b] = [await lit(page), (await side.boundingBox())!];
	expect(b.x).toBeGreaterThan(a.x + a.width);
	const canvas = (await page.locator('.canvas').boundingBox())!;
	expect(b.x + b.width).toBeLessThanOrEqual(canvas.x + canvas.width);

	await side.click();
	await expect(inOpen(page, 'two')).toBeVisible();
	await expect(picker(page)).toContainText('Mock-side');
	await settled(page);
	expect((await lit(page)).width).toBeGreaterThan(a.width); // it went there
	// Its own theme is its own: the first screen keeps the default colors beside it.
	const accent = (selector: string) =>
		page
			.locator(selector)
			.first()
			.evaluate((el) => getComputedStyle(el).getPropertyValue('--np-accent'));
	expect(await accent('[data-screen="default"] .world')).not.toBe(await accent('.canvas > .world'));

	await picker(page).click();
	await page.getByRole('option', { name: /primary/ }).click();
	await expect(inOpen(page, 'one')).toBeVisible();
});

test('shows a scaled screen as large as it is on the desk', async ({ page }) => {
	await open(page, 3);
	await button(page, 'All screens').click();
	await settled(page);
	// 1920 px at 100%, and below it 2560 px at 200%, 200 px further to the right.
	const laptop = button(page, 'Edit Mock-laptop');
	const [a, b] = [await lit(page), (await laptop.boundingBox())!];
	const px = a.width / 1920;
	expect(b.width / px).toBeCloseTo(2560, -1);
	expect(b.height / px).toBeCloseTo(1600, -1);
	expect((b.x - a.x) / px).toBeCloseTo(200, -1);
	const drawn = (await page.locator('[data-screen="Mock-laptop"] .world').boundingBox())!;
	expect(drawn.width).toBeCloseTo(b.width, 0);

	// What is dropped there lands under the pointer, and nothing jumps when that screen opens.
	const from = (await inOpen(page, 'one').boundingBox())!;
	const grip = { x: from.width / 2, y: from.height / 2 };
	await page.mouse.move(from.x + grip.x, from.y + grip.y);
	await page.mouse.down();
	const to = { x: b.x + b.width / 3, y: b.y + b.height / 2 };
	await page.mouse.move(to.x, to.y, { steps: 8 });
	await expect(laptop).toHaveAttribute('data-over', 'true');
	await page.mouse.up();
	await expect(picker(page)).toContainText('Mock-laptop');
	await settled(page);
	const now = await lit(page);
	expect(now.x).toBeCloseTo(b.x, 0);
	expect(now.width).toBeCloseTo(b.width, 0);
	const landed = (await inOpen(page, 'one').boundingBox())!;
	expect(Math.abs(landed.x + grip.x - to.x)).toBeLessThan(3);
	expect(Math.abs(landed.y + grip.y - to.y)).toBeLessThan(3);
});

test('drags a widget to another screen, as one step to undo', async ({ page }) => {
	await open(page);
	await button(page, 'All screens').click();
	await settled(page);
	const from = (await inOpen(page, 'one').boundingBox())!;
	const side = button(page, 'Edit Mock-side');
	const to = (await side.boundingBox())!;
	await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
	await page.mouse.down();
	await page.mouse.move(to.x + to.width / 2, to.y + 40, { steps: 8 });
	await expect(side).toHaveAttribute('data-over', 'true');
	await expect(page.getByText('Moves to Mock-side')).toBeVisible();
	await page.mouse.up();
	await expect(inOpen(page, 'one')).toBeVisible();
	await expect(inOpen(page, 'two')).toBeVisible();
	await expect(page.locator('.widget.selected')).toHaveCount(1);
	await expect(inScreen(page, 'default', 'one')).toHaveCount(0);

	await button(page, 'Undo').click();
	await expect(inOpen(page, 'one')).toBeVisible();
	await expect(inOpen(page, 'two')).toHaveCount(0);
	await expect(button(page, 'Revert')).toHaveCount(0);
});

test('keeps the changes to one screen while another is edited, and reverts them together', async ({
	page
}) => {
	await open(page);
	await inOpen(page, 'one').click();
	await page.keyboard.press('Delete');
	await expect(inOpen(page, 'one')).toHaveCount(0);
	await picker(page).click();
	await page.getByRole('option', { name: /Mock-side/ }).click();
	await expect(inOpen(page, 'two')).toBeVisible();
	await expect(button(page, 'Revert')).toBeVisible();
	await button(page, 'Revert').click();
	await button(page, 'Discard changes').click();
	await expect(inScreen(page, 'default', 'one')).toBeAttached();
	await expect(button(page, 'Revert')).toHaveCount(0);
});

test('chooses the monitor on the pages about one, and nowhere with a single monitor', async ({
	page
}) => {
	await open(page);
	for (const name of ['Themes', 'Background']) {
		await button(page, name).click();
		await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
		await expect(picker(page)).toBeVisible();
	}
	await page.goto('/');
	await expect(page.locator('.canvas.studio.edit')).toBeVisible();
	await expect(picker(page)).toHaveCount(0);
	await expect(button(page, 'All screens')).toHaveCount(0);
	await expect(page.locator('.screen-open')).toHaveCount(0);
});

test('a widget dragged in from Add stops on the first screen it opens', async ({ page }) => {
	await open(page, 3);
	await button(page, 'Add widget').click();
	await page.getByRole('searchbox').fill('clock');
	const from = page.locator('.st-right [draggable="true"]').first();
	await expect(from).toBeVisible();
	const canvas = (await page.locator('.canvas').boundingBox())!;
	const side = (await button(page, 'Edit Mock-side').boundingBox())!;
	const x = side.x + 6;
	const y = side.y + side.height / 2;
	expect(x).toBeGreaterThan(canvas.x);
	const count = await page.locator('.screen-open').count();
	const data = await page.evaluateHandle(() => new DataTransfer());
	await from.dispatchEvent('dragstart', { dataTransfer: data });
	const at = { dataTransfer: data, clientX: x, clientY: y, bubbles: true };
	const world = page.locator('.canvas.studio');
	await world.dispatchEvent('dragover', at);
	await expect(picker(page)).toContainText('Mock-side');
	// Held still while the view slides on.
	for (let i = 0; i < 8; i++) {
		await world.dispatchEvent('dragover', at);
		await page.waitForTimeout(80);
	}
	await world.dispatchEvent('drop', at);
	await expect(picker(page)).toContainText('Mock-side');
	expect(await page.locator('.screen-open').count()).toBe(count);
	await expect(page.locator('.canvas > .world .widget.selected')).toBeVisible();
});

test('shows the wallpaper of every screen, and remembers that', async ({ page }) => {
	const query = { mockLayout: JSON.stringify(LAYOUT), monitors: '2', wallpaper: '1' };
	await page.goto(`/?${new URLSearchParams(query)}`);
	const pictures = page.locator('.desktop-picture');
	await expect(button(page, 'Wallpaper')).toHaveAttribute('aria-pressed', 'false');
	await expect(pictures).toHaveCount(0);
	await button(page, 'Wallpaper').click();
	await expect(pictures).toHaveCount(2);
	const own = page.locator('.canvas > .world .desktop-picture');
	const side = page.locator('[data-screen="Mock-side"] .desktop-picture');
	expect(await own.getAttribute('src')).not.toBe(await side.getAttribute('src'));
	// It lies under the widgets and takes nothing from the pointer.
	await inOpen(page, 'one').click();
	await expect(page.locator('.widget.selected')).toHaveCount(1);
	await page.reload();
	await expect(pictures).toHaveCount(2);
	await button(page, 'Wallpaper').click();
	await expect(pictures).toHaveCount(0);
});

test('the empty card hides when its screen is drawn too small for it', async ({ page }) => {
	const empty = { version: 2, monitors: { default: { root, floating: [] } } };
	await page.goto(`/?${new URLSearchParams({ mockLayout: JSON.stringify(empty), monitors: '3' })}`);
	const card = page.locator('.stage-empty');
	await expect(card).toBeVisible();
	await button(page, 'All screens').click();
	await settled(page);
	expect((await lit(page)).width).toBeLessThan(360);
	await expect(card).toBeHidden();
});
