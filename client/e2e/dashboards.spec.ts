import { test, expect } from '@playwright/test';
import {
	addWidget,
	gotoStudio,
	openCatalog,
	openSection,
	properties,
	watchConsole
} from './helpers';

test('built-in dashboards import and insert as a group without a card, and the export checks its name', async ({
	page
}) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	page.on('dialog', (dialog) => dialog.accept());
	await test.step('import and insert', async () => {
		for (const name of ['Work', 'Gaming', 'Home', 'Minimal']) {
			await openSection(page, 'sacks');
			await page.getByRole('button', { name: new RegExp(`^${name}.*Built in · `) }).click();
			await expect(page.getByText(/Imported 1 widget/)).toBeVisible();
			const catalog = await openCatalog(page);
			await catalog.getByRole('button', { name: `${name} dashboard`, exact: true }).click();
			await catalog.getByRole('button', { name: 'Done', exact: true }).click();
			await page.getByRole('button', { name: /^Zoom to (widgets|selection)/ }).click();
			const group = page
				.locator(`[data-group=""][data-def="dashboard-${name.toLowerCase()}"]`)
				.first();
			await expect(group).toBeVisible();
			await expect(group).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
			await expect(group).toHaveCSS('width', '320px');
			for (const control of await group.locator('.np-dashboard button, .np-dashboard input').all())
				await expect(control).toBeDisabled();
			await group.screenshot({ path: `test-results/dashboard-${name.toLowerCase()}.png` });
		}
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
		await expect(page.locator('.st-page').locator('[role="alert"], [role="status"]')).toBeVisible();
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
