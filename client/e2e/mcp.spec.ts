import { expect, test } from '@playwright/test';
import { addWidget, gotoStudio, openPart, studioPage, watchConsole } from './helpers';

test('MCP reads, edits and verifies the actual editor', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	await page.evaluate(() => {
		const w = window as unknown as {
			__TAURI_INTERNALS__: {
				invoke(command: string, args?: Record<string, unknown>): Promise<unknown>;
			};
			mcpReplies: Record<string, unknown>;
		};
		w.mcpReplies = {};
		const invoke = w.__TAURI_INTERNALS__.invoke.bind(w.__TAURI_INTERNALS__);
		w.__TAURI_INTERNALS__.invoke = (command, args = {}) => {
			if (command === 'mcp_studio_reply') {
				w.mcpReplies[String(args.requestId)] = args.result;
				return Promise.resolve();
			}
			return invoke(command, args);
		};
	});
	const request = async (id: string, name: string, args: unknown) => {
		await page.evaluate(
			({ id, name, args }) =>
				(
					window as unknown as {
						__TAURI_INTERNALS__: { invoke(command: string, args: unknown): Promise<unknown> };
					}
				).__TAURI_INTERNALS__.invoke('plugin:event|emit', {
					event: 'mcp_studio_request',
					payload: { id, name, args }
				}),
			{ id, name, args }
		);
		await expect
			.poll(() =>
				page.evaluate(
					(id) => !!(window as unknown as { mcpReplies: Record<string, unknown> }).mcpReplies[id],
					id
				)
			)
			.toBe(true);
		return page.evaluate(
			(id) => (window as unknown as { mcpReplies: Record<string, unknown> }).mcpReplies[id],
			id
		);
	};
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
	await page.getByRole('button', { name: 'MCP settings', exact: true }).click();
	await expect(page.getByLabel('Enable MCP')).not.toBeChecked();
	await page.getByLabel('Enable MCP').check();
	await expect(page.getByText('Listening at http://127.0.0.1:12345/mcp')).toBeVisible();
	await openPart(studioPage(page), 'Browser access');
	await page.getByLabel('Allow browser tools').check();
	await expect(page.getByText('Restart Widgetsack to apply the change.')).toBeVisible();
	await page.screenshot({ path: 'test-results/studio-mcp-page.png' });
	expect(log.errors).toEqual([]);
	expect(log.mockWarns).toEqual([]);
});
