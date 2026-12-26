import { expect, test, type Page } from '@playwright/test';
import { watchConsole } from './helpers';

// The overlay role: `?mockWindow=main` gives this page the main overlay's window label. The dev mock
// stands in for the backend, which owns the edit mode and broadcasts it.

const EDITOR =
	/OverlayEditor|\/studio\/|Inspector|Outline|WidgetCatalog|Settings|CssEditor|quickjs/;

const layout = JSON.stringify({
	version: 2,
	monitors: {
		default: {
			root: {
				id: 'root',
				kind: 'col',
				children: [
					{
						id: 'cal',
						unit: { id: 'cal', type: 'calendar', rect: { x: 0, y: 0, w: 200, h: 200 }, config: {} },
						basis: { fr: 1 }
					}
				]
			},
			floating: [
				{
					id: 'tap',
					unit: {
						id: 'tap',
						type: 'button',
						rect: { x: 300, y: 300, w: 120, h: 48 },
						config: { label: 'Tap' }
					}
				}
			]
		}
	}
});

type Bridge = { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };

async function gotoOverlay(page: Page) {
	const scripts: string[] = [];
	page.on('request', (request) => scripts.push(new URL(request.url()).pathname));
	await page.goto(`/?mockWindow=main&mockLayout=${encodeURIComponent(layout)}`);
	await expect(page.locator('[data-w="tap"]')).toBeVisible();
	return scripts;
}

const toggleEdit = (page: Page) =>
	page.evaluate(() =>
		(window as unknown as { __TAURI_INTERNALS__: Bridge }).__TAURI_INTERNALS__.invoke(
			'toggle_overlay_edit'
		)
	);

/** Every later write of the layout, as the backend gets it. */
async function saves(page: Page): Promise<() => Promise<string[]>> {
	await page.evaluate(() => {
		const w = window as unknown as { __TAURI_INTERNALS__: Bridge; saved: string[] };
		const invoke = w.__TAURI_INTERNALS__.invoke.bind(w.__TAURI_INTERNALS__);
		w.saved = [];
		w.__TAURI_INTERNALS__.invoke = (command, args) => {
			if (command === 'save_layout') w.saved.push(JSON.stringify(args));
			return invoke(command, args);
		};
	});
	return () => page.evaluate(() => (window as unknown as { saved: string[] }).saved);
}

test('shows the layout without loading any of the editor', async ({ page }) => {
	const log = watchConsole(page);
	const scripts = await gotoOverlay(page);
	await expect(page.locator('[data-w="cal"]')).toBeVisible();
	await expect(page.locator('.canvas')).not.toHaveClass(/edit|studio/);
	await page.waitForTimeout(500);
	expect(scripts.filter((path) => EDITOR.test(path))).toEqual([]);
	expect(log).toEqual({ errors: [], mockWarns: [] });
});

test('edit mode loads the editor, saves each change, and leaves the widgets mounted', async ({
	page
}) => {
	const log = watchConsole(page);
	await gotoOverlay(page);
	const saved = await saves(page);
	const tap = page.locator('[data-w="tap"]');
	await tap.evaluate((el) => (el.id = 'same-element'));

	await toggleEdit(page);
	await expect(page.locator('.overlay-powerbar')).toContainText('Editing default');
	await expect(page.locator('.st-float-left')).toContainText('Tap');
	await page.waitForTimeout(600); // longer than a pending write waits
	expect(await saved()).toEqual([]); // nothing was changed yet
	await tap.click();
	await expect(page.locator('.st-float-right')).toContainText('Button');
	const before = (await tap.boundingBox())!;
	await page.keyboard.press('ArrowRight');
	await expect.poll(async () => (await tap.boundingBox())!.x).toBeGreaterThan(before.x);
	await expect.poll(async () => (await saved()).length).toBeGreaterThan(0);

	await toggleEdit(page);
	await expect(page.locator('.overlay-powerbar')).toHaveCount(0);
	await expect(page.locator('.canvas')).not.toHaveClass(/edit/);
	await expect(page.locator('#same-element')).toBeVisible();
	expect((await tap.boundingBox())!.x).toBeGreaterThan(before.x);
	expect(log.errors).toEqual([]);
});

test('adds from the floating catalog, undoes, and reverts to how it was', async ({ page }) => {
	await gotoOverlay(page);
	await toggleEdit(page);
	const canvas = page.locator('.canvas');
	await expect(page.locator('.overlay-powerbar')).toBeVisible();
	const modes = page.getByRole('group', { name: 'Arrange widgets' });
	const pressed = modes.locator('[aria-pressed="true"]');
	const mode = (await pressed.textContent())!;
	await modes.getByRole('button', { name: 'Flow' }).click();
	await expect(pressed).toHaveText('Flow');
	await modes.getByRole('button', { name: mode }).click();
	await expect(pressed).toHaveText(mode);
	await page.mouse.click(620, 860, { button: 'right' });
	const menu = page.getByRole('menu', { name: 'Widget actions' });
	await expect(menu).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(menu).toHaveCount(0);

	await canvas.locator('[data-w="tap"]').click();
	await page.keyboard.press('Delete');
	await expect(page.locator('[data-w="tap"]')).toHaveCount(0);
	await page.keyboard.press('Control+z');
	await expect(page.locator('[data-w="tap"]')).toBeVisible();
	await page.keyboard.press('Control+y');
	await expect(page.locator('[data-w="tap"]')).toHaveCount(0);
	page.once('dialog', (dialog) => dialog.accept());
	await page.locator('.overlay-powerbar').getByRole('button', { name: 'Revert' }).click();
	await expect(page.locator('[data-w="tap"]')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Revert' })).toHaveCount(0);
});

test('Ctrl+E switches edit mode on and off', async ({ page }) => {
	await gotoOverlay(page);
	await page.keyboard.press('Control+e');
	await expect(page.locator('.overlay-powerbar')).toBeVisible();
	await page.keyboard.press('Control+e');
	await expect(page.locator('.overlay-powerbar')).toHaveCount(0);
});

test('the menu bar panel shows its widgets without the editor or the overlay', async ({ page }) => {
	const scripts: string[] = [];
	page.on('request', (request) => scripts.push(new URL(request.url()).pathname));
	await page.goto('/?mockWindow=menubar');
	await expect(page.locator('.mb-slot')).toHaveCount(3);
	await expect(page.locator('.mb-slot [data-type="readings"]')).toBeVisible();
	const awake = page.getByRole('switch', { name: /^Keep awake/ });
	await awake.click();
	await expect(awake).toBeChecked();
	await page.waitForTimeout(500);
	expect(scripts.filter((path) => EDITOR.test(path) || /Overlay/.test(path))).toEqual([]);
});

test('only controls take clicks, whatever the mode, with a zone over the whole screen', async ({
	page
}) => {
	const free = (id: string, type: string, x: number, config = {}) => ({
		id,
		unit: { id, type, rect: { x, y: 60, w: 200, h: 120 }, config }
	});
	const zone = { id: 'zone', type: 'zone', rect: { x: 0, y: 0, w: 1920, h: 1080 }, config: {} };
	const floating = [
		free('tap', 'button', 60, { label: 'Tap' }),
		free('clock', 'clock', 300),
		free('frame', 'iframe', 540, { url: 'https://page.invalid/' }),
		{ id: 'zone', unit: zone }
	];
	for (const mode of ['free', 'grid']) {
		const root = { id: 'root', kind: 'col', children: [] };
		const saved = { version: 2, monitors: { default: { mode, root, floating } } };
		await page.goto(
			`/?mockWindow=main&mockLayout=${encodeURIComponent(JSON.stringify(saved))}&${mode}`
		);
		const tap = page.locator('[data-w="tap"]');
		await expect(tap).toBeVisible();
		await page.evaluate(() => {
			const bridge = (window as unknown as { __TAURI_INTERNALS__: Bridge }).__TAURI_INTERNALS__;
			const invoke = bridge.invoke;
			bridge.invoke = (command, args) => {
				if (command === 'set_interactive_rects') Object.assign(window, { taking: args!.rects });
				return invoke(command, args);
			};
			document.querySelector('[data-w="tap"]')!.classList.add('changed');
		});
		const takes = (id: string) =>
			page.evaluate((of) => {
				type R = { x: number; y: number; w: number; h: number };
				const rects = (window as unknown as { taking?: R[] }).taking;
				const box = document.querySelector(`[data-w="${of}"]`)!.getBoundingClientRect();
				const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
				return rects?.some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
			}, id);
		await expect.poll(() => takes('tap')).toBe(true);
		for (const id of ['clock', 'frame', 'zone']) expect(await takes(id), id).toBe(false);
		// The zone is not on top of it in the page either.
		await tap.getByRole('button').click({ trial: true });
	}
});

test('a widget that is not set up leads to where that is in Studio', async ({ page }) => {
	// Headlines take no clicks themselves, so only the link may.
	const rect = { x: 60, y: 60, w: 300, h: 160 };
	const floating = [{ id: 'news', unit: { id: 'news', type: 'rss', rect, config: {} } }];
	const root = { id: 'root', kind: 'col', children: [] };
	const saved = { version: 2, monitors: { default: { mode: 'free', root, floating } } };
	await page.goto(`/?mockWindow=main&mockLayout=${encodeURIComponent(JSON.stringify(saved))}`);
	const link = page.getByRole('button', { name: 'Add a feed' });
	await expect(link).toBeVisible();
	await page.evaluate(() => {
		const w = window as unknown as { __TAURI_INTERNALS__: Bridge; asked: unknown; taking: unknown };
		const invoke = w.__TAURI_INTERNALS__.invoke;
		w.__TAURI_INTERNALS__.invoke = (command, args) => {
			if (command === 'set_interactive_rects') w.taking = args!.rects;
			if (command === 'open_setup') w.asked = args!.target;
			return invoke(command, args);
		};
		document.querySelector('[data-w="news"]')!.classList.add('changed');
	});
	const box = (await link.boundingBox())!;
	const taking = () => page.evaluate(() => (window as unknown as { taking?: unknown[] }).taking);
	await expect.poll(async () => (await taking())?.length).toBe(1);
	const [area] = (await taking()) as { x: number; y: number; w: number; h: number }[];
	expect(area.x).toBeCloseTo(box.x, 0);
	expect(area.w).toBeCloseTo(box.width, 0);
	await link.click();
	expect(await page.evaluate(() => (window as unknown as { asked: unknown }).asked)).toBe(
		'{"plugin":"rss"}'
	);

	await page.goto(`/?mockSetup=${encodeURIComponent('{"plugin":"rss"}')}`);
	await expect(page.locator('main[data-page="plugins"]')).toBeVisible();
	await expect(page.getByLabel(/feed/i).first()).toBeVisible();

	const setup = encodeURIComponent('{"monitor":"default","widget":"apps"}');
	saved.monitors.default.floating[0] = {
		id: 'apps',
		unit: { id: 'apps', type: 'launcher', rect, config: {} }
	};
	await page.goto(`/?mockSetup=${setup}&mockLayout=${encodeURIComponent(JSON.stringify(saved))}`);
	await expect(page.locator('.widget.selected[data-w="apps"]')).toBeVisible();
});

test('widgets hide, take no clicks and read no sensors behind a full-screen app', async ({
	page
}) => {
	await gotoOverlay(page);
	const tap = page.locator('[data-w="tap"]');
	await tap.evaluate((el) => (el.id = 'same-element'));
	const covered = (labels: string[]) =>
		page.evaluate(async (payload) => {
			const w = window as unknown as { __TAURI_INTERNALS__: Bridge };
			await w.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
				event: 'covered_changed',
				payload
			});
		}, labels);
	await covered(['overlay-1']);
	await expect(tap).toBeVisible();
	await covered(['main']);
	await expect(tap).toBeHidden();
	await toggleEdit(page);
	await expect(tap).toBeVisible();
	await toggleEdit(page);
	await expect(tap).toBeHidden();
	await covered([]);
	await expect(tap).toBeVisible();
	await expect(page.locator('#same-element')).toHaveCount(1);
});

test('a saved layout takes the place of the own one, which edit mode still opens', async ({
	page
}) => {
	await gotoOverlay(page);
	const tap = page.locator('[data-w="tap"]');
	await page.evaluate(() => {
		const w = window as unknown as { __TAURI_INTERNALS__: Bridge; saves: unknown[]; on: boolean };
		const invoke = w.__TAURI_INTERNALS__.invoke;
		const leaf = {
			id: 'calm',
			unit: { id: 'calm', type: 'clock', rect: { x: 60, y: 60, w: 300, h: 90 }, config: {} }
		};
		const monitor = { root: { id: 'r', kind: 'col', children: [] }, floating: [leaf] };
		w.saves = [];
		w.__TAURI_INTERNALS__.invoke = (command, args) => {
			if (command === 'shown_layouts')
				return Promise.resolve(w.on ? { default: 'Calm' } : {}) as ReturnType<typeof invoke>;
			if (command === 'read_layout')
				return Promise.resolve(
					JSON.stringify({ kind: 'widgetsack/layout', version: 2, name: 'Calm', monitor })
				) as ReturnType<typeof invoke>;
			if (command === 'save_layout') w.saves.push(args);
			return invoke(command, args);
		};
	});
	const show = (on: boolean) =>
		page.evaluate(async (now) => {
			const w = window as unknown as { __TAURI_INTERNALS__: Bridge; on: boolean };
			w.on = now;
			await w.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
				event: 'layout_switched',
				payload: {}
			});
		}, on);
	const calm = page.locator('[data-w="calm"]');
	await show(true);
	await expect(calm).toBeVisible();
	await expect(tap).toHaveCount(0);

	await toggleEdit(page);
	await expect(tap).toBeVisible();
	await expect(calm).toHaveCount(0);
	await expect(page.locator('.overlay-powerbar')).toBeVisible();
	await page.locator('.canvas [data-w="tap"]').click();
	await page.keyboard.press('ArrowRight');
	// Not while editing.
	await show(true);
	await expect(tap).toBeVisible();
	await toggleEdit(page);
	await expect(calm).toBeVisible();

	const saves = await page.evaluate(() =>
		JSON.stringify((window as unknown as { saves: unknown[] }).saves)
	);
	expect(saves).toContain('tap');
	expect(saves).not.toContain('calm');
	await show(false);
	await expect(tap).toBeVisible();
});
