import { expect, test } from '@playwright/test';
import { navItem, openSection, studioPage } from './helpers';

test('a usage command waits in the Inbox until it is activated there', async ({ page }) => {
	const unit = {
		id: 'usage',
		type: 'aiusage',
		rect: { x: 40, y: 40, w: 280, h: 200 },
		config: {
			providers: [{ id: 't', source: 'command', label: 'Team', command: 'team-usage.ps1' }]
		}
	};
	const root = { id: 'root', kind: 'col', children: [] };
	const layout = { version: 2, monitors: { default: { root, floating: [{ id: 'usage', unit }] } } };
	await page.goto(`/?mockUpdate=9.0.0&mockLayout=${encodeURIComponent(JSON.stringify(layout))}`);
	await expect(navItem(page, 'inbox')).toContainText('2');
	await openSection(page, 'inbox');
	const inbox = studioPage(page);
	await expect(inbox.getByText('team-usage.ps1')).toBeVisible();
	await inbox.getByRole('button', { name: 'Test and activate' }).click();
	await expect(inbox.getByText('team-usage.ps1')).toHaveCount(0);
	await inbox.getByRole('button', { name: 'Dismiss' }).click();
	await expect(inbox.getByText('Nothing is waiting for you.')).toBeVisible();
	await expect(navItem(page, 'inbox')).toHaveText('Inbox');
});
