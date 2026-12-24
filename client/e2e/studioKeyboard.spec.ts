import { expect, test, type Page } from '@playwright/test';
import { chooseAction, gotoStudioWithButton, openPart, openSection, properties } from './helpers';

const button = (page: Page) => page.locator('.widget[data-type="button"]');
const gauge = (page: Page) => page.locator('.widget[data-type="gauge"]');
const pick = async (page: Page, both = false) => {
	await gotoStudioWithButton(page);
	const rows = page.getByRole('tree');
	await rows.getByRole('treeitem', { name: /Tap/ }).click();
	if (both) await gauge(page).click({ modifiers: ['Shift'] });
};
const field = (page: Page, name: string) =>
	properties(page).getByRole('spinbutton', { name, exact: true });

test('keys only change a selection that is in view', async ({ page }) => {
	await pick(page);
	await openSection(page, 'themes');
	await page.keyboard.press('Backspace');
	await page.keyboard.press('ArrowDown');
	await openSection(page, 'layouts');
	await expect(button(page)).toBeVisible();
	await expect(field(page, 'y')).toHaveValue('310');
});

test('a dialog opened from More takes the keyboard', async ({ page }) => {
	await pick(page, true);
	await chooseAction(page, 'Arrange…');
	const dialog = page.getByRole('dialog');
	await expect(dialog.locator(':focus')).toHaveCount(1);
	await page.keyboard.press('Backspace');
	await expect(button(page)).toBeVisible();
	await expect(gauge(page)).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	await expect(properties(page).getByText('2 selected')).toBeVisible();
});

test('a position can be negative, and an emptied size waits for a number', async ({ page }) => {
	await pick(page);
	await field(page, 'x').click();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.type('-20');
	await expect(field(page, 'x')).toHaveValue('-20');
	const width = field(page, 'w');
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
});

test('Backspace removes the focused row and moves to the next', async ({ page }) => {
	await pick(page);
	const row = page.getByRole('treeitem', { name: /Gauge/ });
	await row.focus();
	await page.keyboard.press('Backspace');
	await expect(gauge(page)).toHaveCount(0);
	await expect(button(page)).toBeVisible();
	await expect(page.getByRole('treeitem', { name: /Tap/ })).toBeFocused();
});

test('keys in an open list stay there', async ({ page }) => {
	await pick(page);
	await openPart(properties(page), 'Appearance');
	const list = properties(page).locator('.np-select-trigger').first();
	await list.focus();
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Escape');
	await expect(list).toBeFocused();
	await expect(list).toHaveAttribute('aria-expanded', 'false');
	await expect(field(page, 'y')).toHaveValue('310');
});

test('undoing a duplicate leaves nothing selected that is gone', async ({ page }) => {
	await pick(page, true);
	await page.keyboard.press('Control+d');
	await expect(page.locator('.widget')).toHaveCount(4);
	await page.keyboard.press('Control+z');
	await expect(page.locator('.widget')).toHaveCount(2);
	await expect(page.getByText('0 selected')).toHaveCount(0);
});

test('Tab leaves an action field for the next one', async ({ page }) => {
	await pick(page);
	const props = properties(page);
	await props.getByRole('button', { name: 'Add action' }).click();
	await props
		.getByLabel(/entity/i)
		.first()
		.fill('light.kitchen');
	await page.keyboard.press('Tab');
	await expect(props.locator(':focus')).toHaveCount(1);
});

test('Escape closes suggestions before the theme editor', async ({ page }) => {
	await gotoStudioWithButton(page);
	await openSection(page, 'themes');
	await page.getByRole('button', { name: 'New theme' }).click();
	const editor = page.getByRole('dialog', { name: 'Theme editor' });
	await editor.locator('.te-css .cm-content').click();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.type('.a { col');
	await expect(page.locator('.cm-tooltip-autocomplete')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.locator('.cm-tooltip-autocomplete')).toHaveCount(0);
	await expect(editor).toBeVisible();
});

test('a renamed widget keeps the keyboard on its row', async ({ page }) => {
	await pick(page);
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
