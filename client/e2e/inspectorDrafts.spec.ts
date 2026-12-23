import { test, expect, type Page } from '@playwright/test';
import { addWidget, gotoStudio, gotoStudioWithButton, openPart, properties } from './helpers';

// Properties commit-on-blur fields must not lose a draft when the selection moves: the stage selects
// on pointerdown, before the field blurs, which used to remount the CSS editor (dropping the draft)
// or reset the config JSON box to the NEW widget's config before its blur committed.

const moveHandle = (page: Page, name: string) =>
	page.getByRole('button', { name: `Move ${name} widget`, exact: true });

test('a config JSON draft lands on its own widget when another widget is selected', async ({
	page
}) => {
	await gotoStudioWithButton(page);
	await addWidget(page, 'Text');
	// Park it clear of the button's resize handles so the stage click below lands on it.
	for (const [field, value] of [
		['x', '900'],
		['y', '600'],
		['w', '300'],
		['h', '200']
	]) {
		await page.getByLabel(field, { exact: true }).fill(value);
		await page.getByLabel(field, { exact: true }).press('Enter');
	}
	await moveHandle(page, 'button').click();
	await openPart(properties(page), 'Code');
	const json = page.getByRole('textbox', { name: 'Config (JSON)', exact: true });
	await json.fill('{ "label": "draft-for-button" }');

	// Select the Text widget straight from the stage (pointerdown selects before the box blurs).
	await page.locator('.widget[data-type="text"] button.drag-overlay').click();
	await expect(json).not.toHaveValue(/draft-for-button/);

	await moveHandle(page, 'button').click();
	await expect(json).toHaveValue(/"label": "draft-for-button"/);
});

test('Escape in a properties text field keeps the selection', async ({ page }) => {
	await gotoStudioWithButton(page);
	await moveHandle(page, 'button').click();
	await openPart(properties(page), 'Code');
	await page.getByRole('textbox', { name: 'Config (JSON)', exact: true }).focus();
	await page.keyboard.press('Escape');
	await expect(page.locator('.widget.selected')).toHaveCount(1);
	// Outside a text field Escape still deselects.
	await page.getByRole('textbox', { name: 'Config (JSON)', exact: true }).blur();
	await page.keyboard.press('Escape');
	await expect(page.locator('.widget.selected')).toHaveCount(0);
});

test('a changed field keeps its accessible name', async ({ page }) => {
	await gotoStudio(page);
	// A new widget marks nothing: all of it is unsaved. Save, then change one field.
	await addWidget(page, 'Text');
	const width = properties(page).getByLabel('w', { exact: true });
	await expect(width).toHaveAttribute('data-dirty', 'false');
	await page.keyboard.press('Control+s');
	await expect(page.locator('.st-bottom').getByRole('status')).toContainText(/saved/i);
	await width.fill('222');
	await expect(width).toHaveAttribute('data-dirty', 'true');
	await expect(width).toHaveAccessibleName('w');
});
