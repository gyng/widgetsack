import { expect, test, type Page } from '@playwright/test';
import {
	addWidget,
	chooseAction,
	gotoStudio,
	gotoStudioWithButton,
	leftColumn,
	openPart,
	openSection,
	properties,
	rightClickEmptyCanvas,
	settingsPage,
	studioPage
} from './helpers';

// Editing by pointer and keyboard. What the editor does is unit-tested; these prove that it is reached
// through real hit testing, focus and key events. The layout has a gauge and a button ("Tap").

const button = (page: Page) => page.locator('.widget[data-type="button"]');
const gauge = (page: Page) => page.locator('.widget[data-type="gauge"]');
const handle = (page: Page) => button(page).locator('button.drag-overlay');
const row = (page: Page, name: RegExp) => page.getByRole('treeitem', { name });
const field = (page: Page, name: string) =>
	properties(page).getByRole('spinbutton', { name, exact: true });
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
const selected = (page: Page) => page.locator('.widget.selected');

/** An empty point INSIDE the monitor frame: the top element is the frame / root FlowNode div (not a
 * widget, panel or control), and it sits within the .monitor-frame box. */
async function emptyPointInsideMonitor(page: Page): Promise<{ x: number; y: number }> {
	const pt = await page.evaluate(() => {
		const frame = document.querySelector('.monitor-frame')?.getBoundingClientRect();
		if (!frame) return null;
		for (let fy = 0.05; fy < 0.95; fy += 0.05)
			for (let fx = 0.05; fx < 0.95; fx += 0.05) {
				const x = frame.left + frame.width * fx;
				const y = frame.top + frame.height * fy;
				const el = document.elementFromPoint(x, y);
				if (!el || !el.closest('.canvas')) continue;
				if (el.closest('.widget, .splitter, .grid-cell, .ctag, .st')) continue;
				if (el.classList.contains('flow-frame') || el.hasAttribute('data-id')) return { x, y };
			}
		return null;
	});
	if (!pt) throw new Error('no empty point inside the monitor frame found');
	return pt;
}

test('the pointer selects, clears, zooms and removes', async ({ page }) => {
	await gotoStudioWithButton(page);
	// A marquee may start on empty space INSIDE the monitor, not only in the margin around it.
	const box = (await button(page).boundingBox())!;
	const start = await emptyPointInsideMonitor(page);
	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
	await expect(page.locator('.marquee')).toBeVisible();
	await page.mouse.up();
	await expect(button(page)).toHaveClass(/selected/);
	await expect(page.locator('.marquee')).toHaveCount(0);

	const { x, y } = await emptyPointInsideMonitor(page);
	await page.mouse.click(x, y);
	await expect(selected(page)).toHaveCount(0);

	await handle(page).click({ button: 'right' });
	await page.locator('.ctx button.rm', { hasText: 'Remove' }).click();
	await expect(button(page)).toHaveCount(0);
	await undo(page).click();
	await expect(button(page)).toHaveCount(1);

	await handle(page).click();
	await expect(properties(page).getByRole('heading', { level: 1 })).toHaveText(/button/i);
	const zoom = page.getByLabel('Zoom level');
	const before = (await zoom.textContent())!;
	await page.getByRole('button', { name: /^Zoom to (widgets|selection)/ }).click();
	await expect(zoom).not.toHaveText(before);
});

test('the menu of the empty stage adds, splits and, for developers, inspects', async ({ page }) => {
	await gotoStudio(page);
	const items = page.locator('.ctx button');
	const developer = items.filter({ hasText: /Inspect \(devtools\)|Copy debug JSON/ });
	await rightClickEmptyCanvas(page);
	await expect(items.first()).toHaveText(/Add widget…/);
	await expect(developer).toHaveCount(0);
	await items.first().click();
	await expect(page.getByLabel('Filter the add palette')).toBeFocused();

	await rightClickEmptyCanvas(page);
	await items.filter({ hasText: 'Rows and columns…' }).click();
	await items.filter({ hasText: 'Into 2×2 grid' }).click();
	const grid = page.locator('[data-kind="grid"]');
	await expect(grid).toHaveCount(1);
	await expect(grid.locator('> [data-kind]')).toHaveCount(4);
	await expect(undo(page)).toBeEnabled();

	await openSection(page, 'settings');
	await settingsPage(page, 'Help');
	await studioPage(page)
		.getByLabel(/Developer mode/)
		.check();
	await openSection(page, 'layouts');
	await undo(page).click();
	await rightClickEmptyCanvas(page);
	await expect(developer).toHaveText([/Copy debug JSON/, /Inspect/]);
});

test('keys act on the selection, and only while it is in view', async ({ page }) => {
	await gotoStudioWithButton(page);
	await row(page, /Tap/).click();
	await openSection(page, 'themes');
	await page.keyboard.press('Backspace');
	await page.keyboard.press('ArrowDown');
	await openSection(page, 'layouts');
	await expect(button(page)).toBeVisible();
	await expect(field(page, 'y')).toHaveValue('310');

	// Keys in an open list stay there.
	await openPart(properties(page), 'Appearance');
	const list = properties(page).locator('.np-select-trigger').first();
	await list.focus();
	for (const key of ['ArrowDown', 'ArrowDown', 'Escape']) await page.keyboard.press(key);
	await expect(list).toBeFocused();
	await expect(list).toHaveAttribute('aria-expanded', 'false');
	await expect(field(page, 'y')).toHaveValue('310');

	// Escape closes the More menu, not the selection; a dialog from it takes the keyboard.
	await gauge(page).click({ modifiers: ['Shift'] });
	await properties(page).getByRole('button', { name: 'More', exact: true }).click();
	await expect(page.getByRole('menu')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('menu')).toHaveCount(0);
	await expect(selected(page)).toHaveCount(2);
	await chooseAction(page, 'Arrange…');
	const dialog = page.getByRole('dialog');
	await expect(dialog.locator(':focus')).toHaveCount(1);
	await page.keyboard.press('Backspace');
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	await expect(properties(page).getByText('2 selected')).toBeVisible();

	// Undoing a duplicate leaves nothing selected that is gone.
	await page.keyboard.press('Control+d');
	await expect(page.locator('.widget')).toHaveCount(4);
	await page.keyboard.press('Control+z');
	await expect(page.locator('.widget')).toHaveCount(2);
	await expect(page.getByText('0 selected')).toHaveCount(0);

	// Backspace on a row removes it and moves to the next.
	await row(page, /Gauge/).focus();
	await page.keyboard.press('Backspace');
	await expect(gauge(page)).toHaveCount(0);
	await expect(row(page, /Tap/)).toBeFocused();

	// A renamed widget keeps the keyboard on its row.
	await row(page, /Tap/).click();
	await chooseAction(page, 'Save to My widgets');
	await openSection(page, 'widget-designer');
	await page
		.getByRole('button', { name: /^More actions for/ })
		.first()
		.click();
	await page.getByRole('button', { name: /^Rename / }).click();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.type('Lamp');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('button', { name: 'Lamp', exact: true })).toBeFocused();
});

test('number fields wait for a number, and Tab leaves an action field', async ({ page }) => {
	await gotoStudioWithButton(page);
	await row(page, /Tap/).click();
	const width = field(page, 'w');
	await field(page, 'x').click();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.type('-20');
	await expect(field(page, 'x')).toHaveValue('-20');
	await width.click();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.press('Backspace');
	await expect(width).toHaveValue('');
	expect((await button(page).boundingBox())!.width).toBeGreaterThan(20);
	await page.keyboard.type('120');
	await expect(width).toHaveValue('120');
	await width.press('ControlOrMeta+a');
	await page.keyboard.press('Backspace');
	await field(page, 'h').click();
	await expect(width).toHaveValue('120');

	const props = properties(page);
	await props.getByRole('button', { name: 'Add action' }).click();
	await props
		.getByLabel(/entity/i)
		.first()
		.fill('light.kitchen');
	await page.keyboard.press('Tab');
	await expect(props.locator(':focus')).toHaveCount(1);
});

test('a text draft belongs to its own widget and is one undo step', async ({ page }) => {
	await gotoStudioWithButton(page);
	const text = await addWidget(page, 'Text');
	const props = properties(page);
	// A new widget marks nothing: all of it is unsaved. Once saved, a changed field is marked.
	const width = props.getByLabel('w', { exact: true });
	await expect(width).toHaveAttribute('data-dirty', 'false');
	await page.keyboard.press('Control+s');
	await expect(page.locator('.st-bottom').getByRole('status')).toContainText(/saved/i);
	// Clear of the button's resize handles, so that the click on the stage below lands on it.
	for (const [name, value] of [
		['x', '900'],
		['y', '600'],
		['w', '300'],
		['h', '200']
	]) {
		await page.getByLabel(name, { exact: true }).fill(value);
		await page.getByLabel(name, { exact: true }).press('Enter');
	}
	await expect(width).toHaveAttribute('data-dirty', 'true');
	await expect(width).toHaveAccessibleName('w');

	const label = props.getByRole('textbox', { name: 'label', exact: true });
	const before = await label.inputValue();
	await label.focus();
	await page.keyboard.press('End');
	await label.pressSequentially(' hello', { delay: 20 });
	await expect(label).toHaveValue(`${before} hello`);
	await undo(page).click();
	await expect(label).toHaveValue(before);

	// The stage selects on pointerdown, before the field blurs: the draft still lands on the button.
	await row(page, /Tap/).click();
	await openPart(props, 'Code');
	const json = page.getByRole('textbox', { name: 'Config (JSON)', exact: true });
	await json.fill('{ "label": "draft-for-button" }');
	await text.locator('button.drag-overlay').click();
	await expect(json).not.toHaveValue(/draft-for-button/);
	await row(page, /draft-for-button/).click();
	await expect(json).toHaveValue(/"label": "draft-for-button"/);

	// Escape in a text field keeps the selection; outside one it deselects.
	await json.focus();
	await page.keyboard.press('Escape');
	await expect(selected(page)).toHaveCount(1);
	await json.blur();
	await page.keyboard.press('Escape');
	await expect(selected(page)).toHaveCount(0);
});

test('the wordmark menu takes focus on open, roves with the arrows, and Escape closes it back to the button', async ({
	page
}) => {
	await gotoStudio(page);
	const opener = page.getByRole('button', { name: 'Menu', exact: true });
	await opener.focus();
	await page.keyboard.press('Enter');
	const menu = page.getByRole('menu', { name: 'Studio menu' });
	await expect(menu).toBeVisible();
	await expect(opener).toHaveAttribute('aria-expanded', 'true');
	// Focus moved INTO the menu (its first item), not left on the button behind the backdrop.
	const items = menu.getByRole('menuitem');
	await expect(items.first()).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(items.nth(1)).toBeFocused();
	await page.keyboard.press('End');
	await expect(items.last()).toBeFocused();
	await page.keyboard.press('ArrowDown'); // wraps
	await expect(items.first()).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(menu).toHaveCount(0);
	await expect(opener).toBeFocused();
	await expect(opener).toHaveAttribute('aria-expanded', 'false');
});

test('a small window aims the catalog at a row, and still announces the save state', async ({
	page
}) => {
	await page.setViewportSize({ width: 1000, height: 700 });
	await gotoStudio(page);
	await openPart(leftColumn(page), 'Rows and columns');
	await page.getByRole('button', { name: 'Add row', exact: true }).click();
	await properties(page).getByRole('button', { name: 'Add inside', exact: true }).click();
	await expect(leftColumn(page).getByLabel('Filter the add palette')).toBeFocused();
	await expect(leftColumn(page)).toContainText(/Adding (in)?to/i);
	await expect(page.locator('.st-bottom').getByRole('status')).toContainText('until you save');
});

test('a row can be shown by a sensor value', async ({ page }) => {
	const child = { id: 'inner', kind: 'row', children: [] };
	const root = { id: 'root', kind: 'col', children: [child] };
	const layout = { version: 2, monitors: { default: { root, floating: [] } } };
	await page.goto(`/?mockLayout=${encodeURIComponent(JSON.stringify(layout))}`);
	await row(page, /^Row/).click();
	await openPart(properties(page), 'Visibility');
	await properties(page).getByRole('combobox', { name: 'condition type' }).click();
	await page.getByRole('option', { name: 'By a sensor value' }).click();
	const sensor = properties(page).getByRole('combobox', { name: 'condition sensor' });
	await expect(sensor).toBeVisible();
	await sensor.click();
	expect(await page.getByRole('option').count()).toBeGreaterThan(5);
});
