import { expect, test } from '@playwright/test';
import { addWidget, gotoStudio, mcpClient, openPart, studioPage, watchConsole } from './helpers';

test('MCP reads, edits and verifies the actual editor', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	const request = await mcpClient(page);
	const read = (await request('read', 'studio_read', {})) as {
		revision: string;
		target: string;
		floating: unknown[];
	};
	expect(read.revision).toBe('read');
	expect(read.target).toContain('monitor:');
	const changed = (await request('edit', 'studio_apply', {
		revision: read.revision,
		ops: [
			{
				op: 'insert',
				rect: { x: 40, y: 40, w: 320, h: 200 },
				node: {
					ref: 'card',
					kind: 'col',
					gap: 8,
					children: [
						{ ref: 'time', type: 'clock', h: 60, config: { format: 'HH:mm' } },
						{ type: 'gauge', sensor: 'cpu.total', h: 100 }
					]
				}
			}
		]
	})) as { applied: number; refs: Record<string, string>; revision: string };
	expect(changed.applied).toBe(1);
	const widget = page.locator(`[data-w="${changed.refs.time}"]`);
	await expect(widget).toBeVisible();
	const verified = (await request('verify', 'studio_verify', {})) as {
		measured: boolean;
		checked: number;
		issues: { id: string; severity: string }[];
		visualReviewRequired: boolean;
	};
	expect(verified.measured).toBe(true);
	expect(verified.checked).toBeGreaterThan(0);
	expect(verified.visualReviewRequired).toBe(true);
	expect(
		verified.issues.filter((issue) => issue.id === changed.refs.time && issue.severity === 'error')
	).toEqual([]);
	const repeated = (await request('repeat', 'studio_apply', {
		revision: 'read',
		ops: [{ op: 'clear' }]
	})) as {
		error: string;
	};
	expect(repeated.error).toContain('missing or expired');
	const themed = (await request('theme', 'studio_theme', {
		theme: 'vectorscope',
		settings: { Persistence: 'Long' }
	})) as { theme: string };
	expect(themed.theme).toBe('vectorscope');
	await request('before-manual', 'studio_read', {});
	await addWidget(page, 'Text');
	const stale = (await request('stale', 'studio_apply', {
		revision: 'before-manual',
		ops: [{ op: 'clear' }]
	})) as { error: string };
	expect(stale.error).toContain('layout changed');
	await expect(widget).toBeVisible();
	await page.getByRole('button', { name: 'MCP', exact: true }).click();
	await expect(page.getByLabel('Enable MCP')).not.toBeChecked();
	const config = studioPage(page).getByLabel('MCP client configuration');
	await expect(config).toHaveCount(0);
	await openPart(studioPage(page), 'Set up by hand');
	await expect(config).toBeVisible();
	await page.getByLabel('Let agents connect').check(); // the one in the left column
	await expect(page.getByLabel('Enable MCP')).toBeChecked();
	await expect(page.getByText('Listening at http://127.0.0.1:12345/mcp')).toBeVisible();
	await openPart(studioPage(page), 'Browser access');
	await page.getByLabel('Allow browser tools').check();
	await expect(page.getByText('Restart Widgetsack to apply the change.')).toBeVisible();
	await page.screenshot({ path: 'test-results/studio-mcp-page.png' });
	expect(log.errors).toEqual([]);
	expect(log.mockWarns).toEqual([]);
});

test('MCP builds a Readings widget from scratch, corrects a bad reading and changes one', async ({
	page
}) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	const request = await mcpClient(page);
	const catalog = JSON.stringify(await request('look', 'studio_catalog', { types: ['readings'] }));
	expect(catalog).toContain('cores and threads chart every CPU core');
	const insert = (rows: unknown) => ({
		op: 'insert',
		rect: { x: 40, y: 40, w: 280, h: 160 },
		node: { ref: 'card', type: 'readings', config: { rows } }
	});
	const rows = [
		{ id: 'cpu', show: 'bar', sensor: 'cpu.total' },
		{ id: 'free', show: 'number', formula: 'mem.total - mem.used.bytes', label: 'Free memory' }
	];
	await request('r1', 'studio_read', {});
	const wrong = JSON.stringify(
		await request('wrong', 'studio_apply', {
			revision: 'r1',
			ops: [insert([rows[0], { show: 'graph', formula: '1' }])]
		})
	);
	expect(wrong).toContain('reading 2 cannot graph a formula');
	await request('r2', 'studio_read', {});
	const made = (await request('made', 'studio_apply', { revision: 'r2', ops: [insert(rows)] })) as {
		refs: Record<string, string>;
	};
	const labels = page.locator(`[data-w="${made.refs.card}"] .np-system-label`);
	await expect(labels).toHaveText(['CPU', 'Free memory']);
	await request('r3', 'studio_read', {});
	await request('change', 'studio_apply', {
		revision: 'r3',
		ops: [{ op: 'setConfig', id: made.refs.card, config: { rows: [rows[1], { show: 'cores' }] } }]
	});
	await expect(labels.first()).toHaveText('Free memory');
	expect(log.errors).toEqual([]);
});

test('MCP puts glass behind one widget, and says where there is no menu bar', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	const request = await mcpClient(page);
	await request('r1', 'studio_read', {});
	const made = (await request('made', 'studio_apply', {
		revision: 'r1',
		ops: [
			{
				op: 'insert',
				rect: { x: 40, y: 40, w: 200, h: 80 },
				node: { ref: 'clock', type: 'clock' }
			},
			{ op: 'setTokens', id: '$clock', tokens: { '--np-glass': 'clear' } }
		]
	})) as { refs: Record<string, string> };
	const clock = page.locator(`[data-w="${made.refs.clock}"]`);
	await expect(clock).toHaveCSS('--np-glass', 'clear');
	const refused = (await request('bar', 'studio_menu_bar', {})) as { error: string };
	expect(refused.error).toContain('macOS only');
	expect(log.errors).toEqual([]);
});

test('MCP places widgets in words, copies one and hears about an overlap', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	const request = await mcpClient(page);
	type Done = { revision: string; refs: Record<string, string>; issues: { code: string }[] };
	const apply = async (id: string, revision: string, ops: unknown[]) =>
		(await request(id, 'studio_apply', { revision, ops })) as Done;
	await request('r1', 'studio_read', {});
	const made = await apply('made', 'r1', [
		{ op: 'clear' },
		{ op: 'setMode', mode: 'free' },
		{ op: 'insert', at: 'top right', node: { ref: 'cpu', type: 'gauge', sensor: 'cpu.total' } },
		{ op: 'duplicate', id: '$cpu', ref: 'mem', at: { side: 'below', of: '$cpu' } },
		{ op: 'setSensor', id: '$mem', sensor: 'mem.used' }
	]);
	expect(made.issues).toEqual([]);
	const box = async (ref: string) =>
		(await page.locator(`[data-w="${made.refs[ref]}"]`).boundingBox())!;
	const [cpu, mem] = [await box('cpu'), await box('mem')];
	expect(Math.round(mem.x)).toBe(Math.round(cpu.x));
	expect(mem.y).toBeGreaterThan(cpu.y + cpu.height);
	const { floating } = (await request('r2', 'studio_read', {})) as {
		floating: { id: string; rect: object }[];
	};
	const over = await apply('over', 'r2', [
		{ op: 'place', id: made.refs.mem, rect: floating.find((f) => f.id === made.refs.cpu)!.rect }
	]);
	expect(over.issues.map((issue) => issue.code)).toContain('overlap');
	expect(log.errors).toEqual([]);
});
