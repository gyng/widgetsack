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
		await leftColumn(page).getByRole('button', { name: 'Structure' }).click();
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
