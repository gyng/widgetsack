import { test, expect } from '@playwright/test';
import { addWidget, gotoStudio, openSection, properties, watchConsole } from './helpers';

test('a built-in set replaces the layout, and a sack’s name is checked before it is exported', async ({
	page
}) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	page.on('dialog', (dialog) => dialog.accept());
	await test.step('use a set, and go back', async () => {
		await openSection(page, 'sacks');
		const gaming = page.getByRole('button', { name: 'Gaming', exact: true });
		await expect(gaming).toHaveAccessibleDescription('GPU, history, ping and music');
		// Its picture has a widget for each it brings.
		await expect(page.locator('.st-item', { has: gaming }).locator('svg g > rect')).toHaveCount(5);
		await gaming.click();
		await expect(page.locator('.st-page').getByRole('status')).toContainText('Loaded layout');
		await openSection(page, 'layouts');
		const music = page.locator('.world [data-type="nowplaying"]');
		await expect(music).toBeVisible();
		// Fitted to the right edge of this monitor.
		const world = (await page.locator('.world').boundingBox())!;
		const box = (await music.boundingBox())!;
		expect(box.x + box.width).toBeGreaterThan(world.x + world.width * 0.95);
		expect(box.x + box.width).toBeLessThanOrEqual(world.x + world.width);
		await page.getByRole('button', { name: 'Undo', exact: true }).click();
		await expect(page.locator('.world [data-type="ping"]')).toHaveCount(0);
	});
	await test.step('the export checks its name first', async () => {
		await openSection(page, 'sacks');
		const name = page.getByLabel('Sack name');
		await expect(name).toBeVisible();
		const exportBtn = page.getByRole('button', { name: 'Export', exact: true });
		await name.fill('bad/name');
		await expect(exportBtn).toBeDisabled();
		await expect(page.getByRole('alert')).toContainText('letters, numbers');
		await name.fill('my-sack');
		await expect(exportBtn).toBeEnabled();
		await exportBtn.click();
		// (The dev mock's write_sack resolves undefined → no path → the failure line + alert; a real
		// backend returns the path. Either way the outcome is inline.)
		await expect(page.locator('.st-page [role="alert"]')).toBeVisible();
	});
	expect(log.errors).toEqual([]);
	expect(log.mockWarns).toEqual([]);
});

test('service warnings use theme colors and long errors stay inside the widget', async ({
	page
}) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	await page.addStyleTag({
		content: '.canvas { --np-warn: rgb(244, 180, 75); --np-danger: rgb(255, 80, 80); }'
	});
	await page.evaluate(() => {
		const internals = (
			window as unknown as {
				__TAURI_INTERNALS__: { invoke: (command: string, args?: unknown) => Promise<unknown> };
			}
		).__TAURI_INTERNALS__;
		const invoke = internals.invoke.bind(internals);
		internals.invoke = (command, args) => {
			if (command === 'check_service_health') {
				const down = (args as { url: string }).url.endsWith('/down');
				return Promise.resolve({
					status: down ? null : 302,
					latencyMs: 20,
					certificateDays: 60,
					error: down ? `Unavailable: ${'x'.repeat(300)}` : null
				});
			}
			return invoke(command, args);
		};
	});
	await addWidget(page, 'Service Health');
	const endpoint = properties(page).getByRole('textbox', { name: 'endpoint URL', exact: true });
	await endpoint.fill('https://home.example/health');
	const health = page.locator('.world [data-type="servicehealth"] .np-dashboard');
	await expect(health).toHaveAttribute('data-state', 'warning');
	await expect(health).toHaveCSS('color', 'rgb(244, 180, 75)');
	await endpoint.fill('https://home.example/down');
	await expect(health).toHaveAttribute('data-state', 'down');
	await expect(health).toHaveCSS('color', 'rgb(255, 80, 80)');
	expect(await health.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
	expect(log.errors).toEqual([]);
	expect(log.mockWarns).toEqual([]);
});
