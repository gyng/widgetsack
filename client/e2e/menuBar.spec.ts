import { test, expect } from '@playwright/test';
import { gotoStudio, mcpClient, watchConsole } from './helpers';

// The Mac app's webview: Studio shows its macOS settings.
test.use({
	userAgent:
		'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)'
});

test('the menu bar is set up in Settings, and keeps its changes', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	const nav = (id: string) => page.locator(`.st-nav [data-section="${id}"]`);
	await nav('settings').click();
	await page.getByRole('button', { name: 'Menu bar', exact: true }).click();

	const readings = page.getByRole('list', { name: 'Readings' }).getByRole('listitem');
	await page.getByRole('combobox', { name: 'Add a reading' }).click();
	await page.keyboard.type('net.down');
	await page.keyboard.press('Enter');
	await page.getByLabel('Reading label').fill('Net');
	const widgets = page.getByRole('list', { name: 'Panel widgets' }).getByRole('listitem');
	await page.getByRole('combobox', { name: 'Add a widget' }).click();
	await page.getByRole('option', { name: 'Battery' }).click();
	await widgets.nth(3).getByRole('button').first().dragTo(widgets.nth(0));

	// Loaded, so Settings has closed and must read the saved menu bar again.
	await nav('themes').click();
	await expect(page.getByRole('heading', { name: 'Themes', level: 1 })).toBeVisible();
	await nav('settings').click();
	await expect(readings).toHaveText([/^CPU/, /^MEM/, /^Net/]);
	await expect(widgets).toHaveText(['Battery', 'Readings', 'Volume', 'Keep awake']);
	expect(log.errors).toEqual([]);
});

test('your own picture becomes the menu bar icon', async ({ page }) => {
	await gotoStudio(page);
	await page.locator('.st-nav [data-section="settings"]').click();
	await page.getByRole('button', { name: 'Menu bar', exact: true }).click();
	const pick = (name: string, svg: string) =>
		page.getByLabel('Icon image').setInputFiles({
			name,
			mimeType: 'image/svg+xml',
			buffer: Buffer.from(
				`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20">${svg}</svg>`
			)
		});
	const tint = page.getByRole('checkbox', { name: /^Match/ });
	await pick('shape.svg', '<circle cx="20" cy="10" r="8"/>');
	await expect(tint).toBeChecked();
	await expect(page.locator('.mb-shape')).toHaveCSS('mask-image', /^url\("data:image\/png/);
	await pick(
		'flag.svg',
		'<path fill="red" d="M0 0h20v20H0z"/><path fill="blue" d="M20 0h20v20H20z"/>'
	);
	await expect(tint).not.toBeChecked();
	await expect(page.locator('.mb-icons img')).toHaveAttribute('src', /^data:image\/png/);
	await pick('broken.svg', '<oops');
	await expect(page.getByText(/^The picture can't be read/)).toBeVisible();
});

test('an agent sets up the menu bar over MCP', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	const request = await mcpClient(page);
	const now = (await request('look', 'studio_menu_bar', {})) as { items: unknown[] };
	expect(now.items.length).toBeGreaterThan(0);
	const wrong = (await request('wrong', 'studio_menu_bar', {
		widgets: [{ type: 'calender' }]
	})) as { error: string };
	expect(wrong.error).toContain('calendar');
	await request('set', 'studio_menu_bar', {
		items: [{ sensor: 'cpu.total', label: 'CPU' }],
		widgets: [{ type: 'calendar' }],
		look: {
			image:
				'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="8"/></svg>',
			theme: 'nord'
		}
	});
	const { look } = (await request('again', 'studio_menu_bar', {})) as { look: object };
	expect(look).toMatchObject({ icon: 'custom', image: 'set', tint: true, theme: 'builtin:nord' });
	await page.locator('.st-nav [data-section="settings"]').click();
	await page.getByRole('button', { name: 'Menu bar', exact: true }).click();
	await expect(page.getByRole('list', { name: 'Panel widgets' }).getByRole('listitem')).toHaveText([
		'Calendar'
	]);
	expect(log.errors).toEqual([]);
});
