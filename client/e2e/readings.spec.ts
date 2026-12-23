import { test, expect } from '@playwright/test';
import { addWidget, gotoStudio, properties, watchConsole } from './helpers';

test('a System monitor becomes rows that can be reordered, extended and undone', async ({
	page
}) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	const widget = await addWidget(page, 'System monitor');
	const before = await widget.boundingBox();
	const panel = properties(page);
	await panel.getByRole('button', { name: 'Edit rows' }).click();
	const labels = widget.locator('.np-system-label');
	await expect(labels).toHaveText(['CPU', 'Memory', 'GPU']);
	await expect(widget).toHaveAttribute('data-type', 'readings');
	const after = await widget.boundingBox();
	expect([after?.x, after?.y]).toEqual([before?.x, before?.y]);

	const rows = panel.getByRole('list', { name: 'Rows' }).getByRole('listitem');
	await rows.nth(0).getByRole('button').dragTo(rows.nth(2));
	await expect(labels).toHaveText(['Memory', 'GPU', 'CPU']);

	// Typed at full speed: the picker must not lose letters.
	await panel.getByRole('combobox', { name: 'Add a row' }).click();
	await page.keyboard.type('Blank row');
	await page.getByRole('option', { name: 'Blank row' }).click();
	await panel.getByLabel('Row label').fill('Mine');
	await expect(labels).toHaveText(['Memory', 'GPU', 'CPU', 'Mine']);
	expect((await widget.boundingBox())!.height).toBeGreaterThan(after!.height);

	const undo = page.getByRole('button', { name: 'Undo', exact: true });
	for (const left of [4, 3, 3, 3]) {
		await undo.click();
		await expect(labels).toHaveCount(left);
	}
	await expect(widget).toHaveAttribute('data-type', 'system');
	expect(log.errors).toEqual([]);
});
