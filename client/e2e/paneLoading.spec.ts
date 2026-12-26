import { expect, test, type Page } from '@playwright/test';
import { gotoStudio, openSection, properties, studioPage } from './helpers';

async function delayModule(page: Page, name: string) {
	let release!: () => void;
	let requested!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	const request = new Promise<void>((resolve) => {
		requested = resolve;
	});
	await page.route(`**/${name}.tsx*`, async (route) => {
		requested();
		await gate;
		await route.continue();
	});
	return { release, request };
}

test('a delayed section keeps the frame mounted and can be left immediately', async ({ page }) => {
	const { release, request } = await delayModule(page, 'BackgroundPanel');
	await gotoStudio(page);
	await request;
	let navigations = 0;
	page.on('framenavigated', (frame) => {
		if (frame === page.mainFrame()) navigations++;
	});
	const chrome = page.locator('.st-top');
	await chrome.evaluate((el) => {
		(el as HTMLElement).dataset.preserved = 'yes';
	});
	try {
		await openSection(page, 'background');
		await expect(chrome).toBeVisible();
		await expect(page.getByRole('navigation', { name: 'Studio sections' })).toBeVisible();
		await expect(studioPage(page).getByText('Loading Background…', { exact: true })).toBeVisible();
		// The title is already where it will be.
		await expect(page.getByRole('heading', { name: 'Background', level: 1 })).toBeVisible();
		await page.screenshot({ path: 'test-results/pane-loading-section.png' });
		await openSection(page, 'layouts');
		await expect(page.getByRole('tree', { name: 'Layout outline' })).toBeVisible();
		await expect(studioPage(page).getByText('Loading Background…', { exact: true })).toHaveCount(0);
	} finally {
		release();
	}
	await openSection(page, 'background');
	await expect(page.getByRole('heading', { name: 'Background', level: 1 })).toBeVisible();
	await expect(chrome).toHaveAttribute('data-preserved', 'yes');
	expect(navigations).toBe(0);
});

test('slow properties cannot hide navigation or the canvas', async ({ page }) => {
	const { release } = await delayModule(page, 'Inspector');
	const loading = properties(page).getByText('Loading the settings…', { exact: true });
	try {
		await gotoStudio(page);
		await page.getByRole('treeitem').first().click();
		await expect(loading).toBeVisible();
		await expect(page.locator('.st-top')).toBeVisible();
		await expect(page.locator('.st-bottom')).toBeVisible();
		await expect(page.getByRole('navigation', { name: 'Studio sections' })).toBeVisible();
		await expect(page.getByRole('tree', { name: 'Layout outline' })).toBeVisible();
		await expect(page.locator('.widget').first()).toBeVisible();
	} finally {
		release();
	}
	await expect(page.getByRole('region', { name: 'Properties', exact: true })).toBeVisible();
});

test('a slow My widgets column leaves the navigation in place and Layout reachable', async ({
	page
}) => {
	await page.setViewportSize({ width: 1024, height: 768 });
	const { release } = await delayModule(page, 'DesignerListPanel');
	try {
		await gotoStudio(page);
		await openSection(page, 'widget-designer');
		await expect(page.getByRole('navigation', { name: 'Studio sections' })).toBeVisible();
		await openSection(page, 'layouts');
		await expect(page.getByRole('tree', { name: 'Layout outline' })).toBeVisible();
	} finally {
		release();
	}
	await openSection(page, 'widget-designer');
	await expect(
		page.getByRole('searchbox', { name: 'Filter custom widgets and templates' })
	).toBeVisible();
});
