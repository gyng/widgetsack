import { test, expect } from '@playwright/test';
import { addWidget, gotoStudio, openCatalog, openPart, properties } from './helpers';

// The clock-cluster TEMPLATE OPTIONS, end to end (the pure resolve/apply logic is unit-tested in
// core/templates.test.ts). In the catalog's Templates group the clock opens a setup dialog: a <Select>
// per ParamSpec and "Add to layout". Picking options then inserting
// must flow chosen → resolveTemplateOptions → applyParams onto the template tree → the insertTemplate
// op → live clock meters. The specs are the SAME ParamSpecs a def cloned from the template keeps.
//
// DOM order of the cluster's four clocks is time · weekday · date · month, so
// .np-clock .value .nth(0) is the time and .nth(1) is the weekday.

/** Open a template's setup dialog from the catalog (searching shows its folded group). */
async function setUp(page: import('@playwright/test').Page, name: string): Promise<void> {
	await openCatalog(page);
	await page.getByLabel('Filter the add palette').fill(name);
	await page.getByRole('button', { name: `Set up ${name}`, exact: true }).click();
}

test('template options reach the inserted widgets', async ({ page }) => {
	await gotoStudio(page);
	await setUp(page, 'Clock (JP weekday)');
	for (const [label, choice] of [
		['Time', '5:00 PM'],
		['Weekday', 'English']
	]) {
		await page.getByRole('combobox', { name: `Clock (JP weekday) — ${label}` }).click();
		await page.locator('.np-select-option', { hasText: choice }).click();
	}
	await page.getByRole('button', { name: 'Add to layout', exact: true }).click();
	const values = page.locator('.world .widget.selected .np-clock .value');
	await expect(values.first()).toHaveText(/^\d{1,2}:\d{2}\s(AM|PM)$/);
	await expect(values.nth(1)).toHaveText(/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/);
});

test('System monitor and Network speed offer smooth charts on insertion', async ({ page }) => {
	await gotoStudio(page);
	await addWidget(page, 'Clock');
	for (const name of ['System monitor (legacy)', 'Network speed']) {
		await setUp(page, name);
		const option = page.getByRole('combobox', { name: `${name} — Smooth charts`, exact: true });
		await expect(option).toContainText('Off');
		await option.click();
		await page.getByRole('option', { name: 'On', exact: true }).click();
		await expect(option).toContainText('On');
		await page.getByRole('button', { name: 'Add to layout', exact: true }).click();
		await expect(properties(page).getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
			name
		);
		const smooth = page.getByRole('checkbox', { name: 'Smooth charts', exact: true });
		await expect(smooth, name).toBeChecked();
		await smooth.uncheck();
		await expect(smooth).not.toBeChecked();
		await page.getByRole('button', { name: 'Undo', exact: true }).click();
		await expect(smooth).toBeChecked();
	}
	await addWidget(page, 'CPU');
	await openPart(properties(page), 'Appearance');
	const cpuSmooth = page.getByRole('checkbox', { name: 'Smooth charts', exact: true });
	await expect(cpuSmooth).not.toBeChecked();
	await cpuSmooth.check();
	await expect(cpuSmooth).toBeChecked();
});
