import { test, expect, type Locator, type Page } from '@playwright/test';
import {
	addWidget,
	gotoStudio,
	openPart,
	previewTemplate,
	properties,
	watchConsole
} from './helpers';

/** Choose `option` in the shared Select called `name`. */
async function pick(page: Page, scope: Locator, name: string, option: string): Promise<void> {
	await scope.getByRole('combobox', { name, exact: true }).click();
	await page.getByRole('option', { name: option, exact: true }).click();
}

test('AI Usage defaults to Codex and Claude and exposes provider options', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	const widget = await addWidget(page, 'AI Usage');
	const meter = widget.locator('.np-ai-usage');
	const panel = properties(page);
	const codex = panel.getByRole('group', { name: 'Codex', exact: true });
	await expect(meter.getByRole('region', { name: 'Codex usage' })).toBeVisible();
	await expect(meter).toContainText('58%');
	await expect(meter.locator('[data-provider-icon="claude"]')).toBeVisible();
	await expect(meter.locator('[data-provider-icon="codex"]')).toBeVisible();
	await openPart(codex, 'Codex');
	await pick(page, codex, 'Icon', 'DeepSeek');
	await expect(meter.locator('[data-provider-icon="deepseek"]')).toBeVisible();
	await pick(page, codex, 'Icon', 'Automatic');
	await expect(meter.locator('[data-provider-icon="codex"]')).toHaveCSS(
		'background-color',
		'rgb(237, 237, 237)'
	);
	await openPart(panel, 'Appearance');
	await panel.getByRole('checkbox', { name: 'provider icons', exact: true }).uncheck();
	await expect(meter.getByRole('region', { name: 'Codex usage' })).toContainText('Codex');
	await panel.getByRole('checkbox', { name: 'provider icons', exact: true }).check();
	await expect(meter.locator('header')).toHaveCount(0);
	await expect(meter).toHaveCSS('font-size', '14px');
	await expect(meter.locator('.usage-value-mode')).toHaveCount(0);
	await codex.getByRole('checkbox', { name: 'Rate / ETA', exact: true }).check();
	await expect(meter.locator('.usage-inline-rate').first()).toHaveCSS('font-size', '12px');
	expect((await meter.locator('.usage-inline-rate').first().boundingBox())!.width).toBeLessThan(85);
	await expect(meter.locator('.usage-inline-rate .usage-item-caption')).toHaveCount(0);
	await codex.getByRole('button', { name: 'Settings for Codex week' }).click();
	const week = codex.getByRole('group', { name: 'Codex week settings' });
	await pick(page, week, 'Display', 'Used');
	await expect(meter).toContainText('42%');
	await pick(page, week, 'Display', 'Left');
	await expect(meter).toContainText('58%');
	await pick(page, panel, 'layout', 'Detailed');
	await codex.getByRole('textbox', { name: 'Label', exact: true }).fill('Work Codex');
	await expect(meter).toContainText('Work Codex');
	await panel
		.getByRole('group', { name: 'Work Codex', exact: true })
		.getByRole('checkbox', { name: 'Graph', exact: true })
		.check();
	await expect(meter).toContainText('No tokens readings available');
	await expect(meter).toHaveCSS('scrollbar-width', 'thin');
	await expect(meter).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
	expect(log.errors).toEqual([]);
	expect(log.mockWarns).toEqual([]);
});

test('compact and detailed presets remain centered and use theme-native transparent surfaces', async ({
	page
}) => {
	await gotoStudio(page);
	for (const name of ['Minimal quotas', 'Compact quotas', 'Detailed activity']) {
		await previewTemplate(page, `AI Usage · ${name}`);
		const meter = page.locator('.world .np-ai-usage');
		await expect(meter).toBeVisible();
		await expect(meter).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
		if (name !== 'Detailed activity') {
			await expect(meter.locator('.usage-compact-row')).toHaveCount(2);
			expect(await meter.evaluate((e) => e.scrollHeight)).toBeLessThanOrEqual(
				name === 'Compact quotas' ? 112 : 44
			);
		}
		const rect = await meter.boundingBox();
		const stage = await page.locator('.canvas').boundingBox();
		expect(Math.abs(rect!.x + rect!.width / 2 - (stage!.x + stage!.width / 2))).toBeLessThan(3);
		await page.screenshot({
			path: `test-results/ai-usage-${name.toLowerCase().replaceAll(' ', '-')}.png`
		});
	}
});

test('quota columns align one and three digit percentages in every density', async ({ page }) => {
	await page.route('**/src/lib/devMock.ts', async (route) => {
		const response = await route.fetch();
		const body = (await response.text()).replace(
			/used:\s*42,/,
			'used: args.request.source === "codex" ? 99 : 0,'
		);
		await route.fulfill({ response, body });
	});
	await gotoStudio(page);
	for (const name of ['Minimal quotas', 'Compact quotas', 'Detailed activity']) {
		await previewTemplate(page, `AI Usage · ${name}`);
		const meter = page.locator('.world .np-ai-usage');
		const values = [];
		for (const provider of ['Codex', 'Claude']) {
			const region = meter.getByRole('region', { name: `${provider} usage` });
			const value = region
				.locator(
					name === 'Detailed activity'
						? '.usage-metric .usage-row > strong'
						: '.usage-inline-metric[data-kind="quota"] > b'
				)
				.first();
			await expect(value).toHaveText(`${provider === 'Codex' ? '1%' : '100%'}`);
			values.push((await value.boundingBox())!);
		}
		expect(Math.abs(values[0].x + values[0].width - values[1].x - values[1].width)).toBeLessThan(1);
	}
});

test('wrapped compact readings keep the provider icon in its own gutter', async ({ page }) => {
	await gotoStudio(page);
	await previewTemplate(page, 'AI Usage · Compact quotas');
	const meter = page.locator('.world .np-ai-usage');
	await meter.evaluate((el) => {
		el.style.width = '80px';
	});
	const row = meter.getByRole('region', { name: 'Codex usage' });
	const icon = (await row.locator('.usage-provider-icon').boundingBox())!;
	const positions = await row.evaluate((el) =>
		Array.from(el.children)
			.filter((child) => !child.classList.contains('usage-provider-icon'))
			.map((child) => {
				const r = child.getBoundingClientRect();
				return { x: r.x, y: r.y };
			})
	);
	expect(positions.length).toBeGreaterThan(1);
	expect(positions.some((p) => p.y > positions[0].y + 5)).toBe(true);
	for (const position of positions) expect(position.x).toBeGreaterThan(icon.x + icon.width);
});

test('hidden quota labels and suffixes do not reserve empty space', async ({ page }) => {
	await gotoStudio(page);
	for (const name of ['Minimal quotas', 'Compact quotas']) {
		await previewTemplate(page, `AI Usage · ${name}`);
		const quotas = page.locator('.world .usage-inline-metric[data-kind="quota"]');
		await expect(quotas.first()).toBeVisible();
		const gaps = await quotas.evaluateAll((items) =>
			items.map((item) => {
				const cell = item.getBoundingClientRect();
				const value = item.querySelector('b')!.getBoundingClientRect();
				return { trailing: cell.right - value.right, leading: value.left - cell.left };
			})
		);
		for (const gap of gaps) {
			expect(Math.abs(gap.trailing)).toBeLessThan(1);
			if (name === 'Minimal quotas') expect(Math.abs(gap.leading)).toBeLessThan(1);
		}
	}
});

test('selected readings reorder independently and reset countdowns can be toggled', async ({
	page
}) => {
	await gotoStudio(page);
	const widget = await addWidget(page, 'AI Usage');
	const meter = widget.locator('.np-ai-usage');
	const codex = properties(page).getByRole('group', { name: 'Codex', exact: true });
	await openPart(codex, 'Codex');
	// Every reading keeps its switch and its Edit action in the same two columns.
	const positions = await codex
		.getByRole('list', { name: 'Codex reading order' })
		.getByRole('listitem')
		.evaluateAll((rows) =>
			rows.map((row) =>
				[...row.querySelectorAll('input, button')].map((el) => el.getBoundingClientRect().x)
			)
		);
	expect(positions.length).toBeGreaterThan(1);
	for (const row of positions) {
		expect(row).toHaveLength(2);
		for (let column = 0; column < 2; column++)
			expect(Math.abs(row[column] - positions[0][column])).toBeLessThan(1);
	}
	const settings = (reading: string) =>
		codex.getByRole('button', { name: `Settings for Codex ${reading}`, exact: true });
	const earlier = (reading: string) =>
		codex.getByRole('button', { name: `Move Codex ${reading} earlier`, exact: true });
	await settings('week').click();
	await codex.getByRole('textbox', { name: 'Codex week label override', exact: true }).fill('Wk');
	await expect(meter.getByRole('region', { name: 'Codex usage' })).toContainText('Wk');
	await codex.getByRole('checkbox', { name: 'Tokens', exact: true }).check();
	await settings('tokens').click();
	await earlier('tokens').click();
	await earlier('tokens').click();
	const region = meter.getByRole('region', { name: 'Codex usage' });
	await expect(region.locator('.usage-inline-metric').first()).toContainText('Tok');
	await expect(region).toContainText('1.25M');
	await expect(region).not.toContainText('1.25M tokens');
	await settings('banked').click();
	await earlier('banked').click();
	await earlier('banked').click();
	await earlier('banked').click();
	const bank = await region.getByTitle('Banked resets', { exact: true }).boundingBox();
	const tokens = await region.locator('[data-kind="tokens"]').boundingBox();
	expect(bank!.x).toBeLessThan(tokens!.x);
	const resets = codex.getByRole('checkbox', { name: 'Resets in', exact: true });
	await resets.check();
	await expect(region.locator('.usage-reset-short')).toHaveText(/\d+[hdw]/);
	await resets.uncheck();
	await expect(region.locator('.usage-reset-short')).toHaveCount(0);
});
