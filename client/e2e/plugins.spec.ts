import { expect, test } from '@playwright/test';
import { gotoStudio, openSection } from './helpers';

test('a plugin opens once, at its full size, with its name where it was clicked', async ({
	page
}) => {
	await gotoStudio(page);
	await openSection(page, 'plugins');
	const section = (id: string) => page.locator(`.st-page [data-section="${id}"]`);
	const heading = (id: string) => section(id).getByRole('button').first();
	// Upwards: what closes is below, so nothing but the opening itself could move a name.
	for (const id of ['mqtt', 'weather', 'home-assistant']) {
		await heading(id).scrollIntoViewIfNeeded();
		const before = (await heading(id).boundingBox())!;
		// Every size it is drawn at, from the click on.
		await section(id).evaluate((el) => {
			const heights: number[] = [];
			Object.assign(window, { heights });
			const look = () => {
				const height = Math.round(el.getBoundingClientRect().height);
				if (height !== heights.at(-1)) heights.push(height);
				requestAnimationFrame(look);
			};
			look();
		});
		await heading(id).click();
		await expect(section(id).getByRole('button', { name: /^(Save|Connect)/ })).toBeVisible();
		await page.waitForTimeout(300);
		const heights = await page.evaluate(() => (window as unknown as { heights: number[] }).heights);
		expect(heights).toHaveLength(2);
		const after = (await heading(id).boundingBox())!;
		expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1);
	}
});
