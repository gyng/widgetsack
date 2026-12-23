import { expect, test } from '@playwright/test';
import { gotoStudio, studioPage } from './helpers';

// SwiftShader is slow enough to be refused, so what is checked here is the way in and out of an effect.
// Its look and its cost are checked on a real graphics card by hand.

test('GPU themes say what they cost, and Settings limits them', async ({ page }) => {
	await gotoStudio(page);
	await studioPage(page, 'Themes');
	await expect(page.getByRole('heading', { name: 'GPU', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Overdrive GPU Always moving' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Frosted glass', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Limit them in Settings.' }).click();

	const pick = async (setting: string, before: string, option: string) => {
		const select = page.getByLabel(setting);
		await expect(select).toHaveText(before);
		await select.click();
		await page.getByRole('option', { name: option, exact: true }).click();
	};
	await pick('GPU effects frame rate', '30 fps', '10 fps');
	await pick('GPU effects resolution', '75%', '25%');
	await page.reload();
	await studioPage(page, 'Settings');
	await expect(page.getByLabel('GPU effects frame rate')).toHaveText('10 fps');
	await expect(page.getByLabel('GPU effects resolution')).toHaveText('25%');
});
