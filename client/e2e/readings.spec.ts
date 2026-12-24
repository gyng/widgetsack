import { test, expect } from '@playwright/test';
import { addWidget, gotoStudio, openCatalog, openGroup, properties, watchConsole } from './helpers';

test('readings and sensors are picked from a list, reordered and undone', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	await test.step('System monitor to readings', async () => {
		const widget = await addWidget(page, 'System monitor');
		const before = await widget.boundingBox();
		const panel = properties(page);
		await panel.getByRole('button', { name: 'Edit readings' }).click();
		const labels = widget.locator('.np-system-label');
		await expect(labels).toHaveText(['CPU', 'Memory', 'GPU']);
		await expect(widget).toHaveAttribute('data-type', 'readings');
		const after = await widget.boundingBox();
		expect([after?.x, after?.y]).toEqual([before?.x, before?.y]);

		const rows = panel.getByRole('list', { name: 'Readings' }).getByRole('listitem');
		await rows.nth(0).getByRole('button').dragTo(rows.nth(2));
		await expect(labels).toHaveText(['Memory', 'GPU', 'CPU']);

		// Typed at full speed: the picker must not lose letters.
		await panel.getByRole('combobox', { name: 'Add a reading' }).click();
		await page.keyboard.type('Blank reading');
		await page.getByRole('option', { name: 'Blank reading' }).click();
		await panel.getByLabel('Reading label').fill('Mine');
		await expect(labels).toHaveText(['Memory', 'GPU', 'CPU', 'Mine']);
		expect((await widget.boundingBox())!.height).toBeGreaterThan(after!.height);

		const undo = page.getByRole('button', { name: 'Undo', exact: true });
		for (const left of [4, 3, 3, 3]) {
			await undo.click();
			await expect(labels).toHaveCount(left);
		}
		await expect(widget).toHaveAttribute('data-type', 'system');
	});
	await test.step('Sensor History', async () => {
		const catalog = await openCatalog(page);
		await openGroup(catalog, 'System');
		await catalog.getByRole('button', { name: /^Sensor History —/ }).click();
		const panel = properties(page);
		const sensors = panel.getByRole('list', { name: 'Sensors' }).getByRole('listitem');
		const legend = page.locator('.world [data-type="history"] .history-legend > span');
		await expect(sensors).toHaveCount(2);
		await panel.getByRole('combobox', { name: 'Add a sensor' }).click();
		await page.keyboard.type('mem.used');
		await page.keyboard.press('Enter');
		await expect(legend).toHaveText([/^CPU/, /^GPU/, /^Memory/]);
		await sensors.nth(2).getByRole('button').first().dragTo(sensors.nth(0));
		await expect(legend).toHaveText([/^Memory/, /^CPU/, /^GPU/]);
	});
	expect(log.errors).toEqual([]);
	expect(log.mockWarns).toEqual([]);
});
