import { type Page, type Locator, expect } from '@playwright/test';

// Shared helpers for the studio e2e suite. Everything runs against the SPA served by Vite with the dev
// Tauri mock (src/lib/devMock.ts) installed — a real browser drives the studio with a stubbed backend.
// See playwright.config.ts for the why (real layout engine vs happy-dom; no live sensors/persistence).

/** For the first page of a browser, which is slow on a busy PC. What follows keeps the short limit. */
const START_MS = 20_000;

/** Boot the studio (the dev mock forces the 'studio' window role + edit mode) and wait for the chrome. */
export async function gotoStudio(page: Page): Promise<void> {
	await page.goto('/');
	// editMode is auto-enabled on studio boot (useStudioInit.setEditModeImmediate); ALL chrome is gated
	// behind it, so .canvas.studio.edit being visible is the signal the editor is fully up.
	await expect(page.locator('.canvas.studio.edit')).toBeVisible({ timeout: START_MS });
}

/** The Studio on a layout of its own: a gauge and a floating button, clear of each other. */
export async function gotoStudioWithButton(page: Page): Promise<void> {
	const widget = (id: string, type: string, rect: object, config: object) => ({
		id,
		unit: { id, type, rect, config }
	});
	const floating = [
		widget('gauge-1', 'gauge', { x: 210, y: 16, w: 110, h: 110 }, {}),
		widget('button-1', 'button', { x: 16, y: 310, w: 90, h: 44 }, { label: 'Tap' })
	];
	const root = { id: 'root', kind: 'col', children: [] };
	const layout = JSON.stringify({ version: 2, monitors: { default: { root, floating } } });
	await page.goto(`/?mockLayout=${encodeURIComponent(layout)}`);
	await expect(page.locator('.canvas.studio.edit')).toBeVisible({ timeout: START_MS });
	await expect(page.locator('.widget[data-type="button"]')).toBeVisible();
}

/**
 * Attach console/error watchers BEFORE navigating. Returns the two things a clean boot must never
 * produce: real JS errors (the benign favicon-404 is filtered) and the harness's own unmocked-command
 * warning — so a NEW unmocked Tauri command surfaces immediately instead of silently returning null.
 */
export function watchConsole(page: Page): { errors: string[]; mockWarns: string[] } {
	const errors: string[] = [];
	const mockWarns: string[] = [];
	page.on('console', (m) => {
		const t = m.text();
		if (m.type() === 'error' && !/favicon/i.test(t)) errors.push(t);
		if (m.type() === 'warning' && t.includes('[devMock] unhandled command')) mockWarns.push(t);
	});
	page.on('pageerror', (e) => errors.push(String(e)));
	return { errors, mockWarns };
}

/** A Studio section in the left column's navigation, by its stable id (canvas/studioSections.ts). */
export function navItem(page: Page, id: string): Locator {
	return page.locator(`.st-nav [data-section="${id}"]`);
}

/** Switch the studio to a section (by id). */
export async function openSection(page: Page, id: string): Promise<void> {
	await navItem(page, id).click();
}

/** The three columns, and the full-width pages that replace the canvas and properties. */
export const leftColumn = (page: Page): Locator => page.locator('.st-left');
export const properties = (page: Page): Locator => page.locator('.st-right');
export const studioPage = (page: Page): Locator => page.locator('.st-page');

/** One of the pages of Settings, which must be open. */
export const settingsPage = (page: Page, name: string): Promise<void> =>
	page
		.getByRole('navigation', { name: 'Settings pages' })
		.getByRole('button', { name, exact: true })
		.click();

/** Open a collapsed section (a heading button with a + or –) inside `scope`. */
export async function openPart(scope: Locator, title: string | RegExp): Promise<void> {
	const name = typeof title === 'string' ? new RegExp(`^${title}( |$)`) : title;
	const heading = scope.getByRole('heading').getByRole('button', { name }).first();
	if ((await heading.getAttribute('aria-expanded')) !== 'true') await heading.click();
}

/** Split the monitor from the menu of its empty part. */
export async function splitCanvas(
	page: Page,
	into: 'rows' | 'columns' | '2×2 grid'
): Promise<void> {
	await rightClickEmptyCanvas(page);
	const items = page.locator('.ctx button');
	await items.filter({ hasText: 'Rows and columns…' }).click();
	await items.filter({ hasText: `Into ${into}` }).click();
}

/** Open a group of the widget catalog; they start closed. */
export async function openGroup(catalog: Locator, name: string): Promise<void> {
	const heading = catalog.getByRole('button', { name: `${name} section`, exact: true });
	if ((await heading.getAttribute('aria-expanded')) !== 'true') await heading.click();
}

/** Open the widget catalog in the right column (Layout section) and return the column. */
export async function openCatalog(page: Page): Promise<Locator> {
	await openSection(page, 'layouts');
	await page.getByRole('button', { name: 'Add widget', exact: true }).click();
	await page.getByLabel('Filter the add palette').fill('');
	return properties(page);
}

/** Open the designer and read-only-preview a built-in template by its exact name. */
export async function previewTemplate(page: Page, name: string): Promise<void> {
	await openSection(page, 'widget-designer');
	const entry = page.getByRole('button', { name, exact: true });
	await clickEntry(page, name, entry);
}

/**
 * Add a widget from the catalog (Layout section) and return the now-selected host.
 * `type` is the palette LABEL (e.g. "Gauge", "Analog Clock"). The palette button's accessible name
 * is "<label> — <description>" (the description was folded into the aria-label), so we anchor on the
 * label: the accessible name is exactly the label, or the label followed by the " — " separator. The
 * anchor avoids the substring collisions a bare name match would hit (e.g. "Bar" ⊂ Gauge's
 * "…linear bar…", "Text" ⊂ Transcribe's "…speech-to-text…").
 */
export async function addWidget(page: Page, type: string): Promise<Locator> {
	const catalog = await openCatalog(page);
	const label = type.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); // escape regex metachars in the label
	// The add selects the new widget. When a widget is ALREADY selected (a second add), waiting for
	// `.widget.selected` to be visible passes at once — before the click has even committed — and the
	// caller then measures / edits the PREVIOUS widget. So wait for the selection to move to a new id.
	const selected = page.locator('.widget.selected');
	const before = (await selected.count()) ? await selected.first().getAttribute('data-w') : null;
	const entry = catalog.getByRole('button', { name: new RegExp(`^${label}( — |$)`) });
	// Its group may be closed, so search for it. Desktop, the first group, can have one of the same name.
	await catalog.getByRole('searchbox').fill(type);
	await entry.last().click();
	await expect(selected.first()).toBeVisible();
	await expect(selected.first()).not.toHaveAttribute('data-w', before ?? '');
	const id = await selected.first().getAttribute('data-w');
	expect(id, 'the added widget host carries its id').toBeTruthy();
	// A stable handle on THIS widget, not on "whatever is selected now", so a later add or a deselect
	// can't silently retarget the caller's locator.
	return page.locator(`.widget[data-w="${id}"]`);
}

/**
 * Right-click an EMPTY spot on the stage so the canvas/root context menu opens (not a widget menu).
 * Scans for a point whose top element is the canvas/world/flow-frame (i.e. not a widget or a panel).
 */
export async function rightClickEmptyCanvas(page: Page): Promise<void> {
	const pt = await page.evaluate(() => {
		const c = document.querySelector('.canvas.studio')?.getBoundingClientRect();
		if (!c) return null;
		for (let fy = 0.9; fy > 0.3; fy -= 0.05)
			for (let fx = 0.3; fx < 0.78; fx += 0.05) {
				const x = c.x + c.width * fx;
				const y = c.y + c.height * fy;
				const el = document.elementFromPoint(x, y);
				if (
					el &&
					(el.classList.contains('canvas') ||
						el.classList.contains('world') ||
						el.classList.contains('flow-frame'))
				)
					return { x, y };
			}
		return null;
	});
	if (!pt) throw new Error('no empty canvas point found to right-click');
	await page.mouse.click(pt.x, pt.y, { button: 'right' });
}

/** Runs one of the selection's actions from the More menu beside its name. */
export async function chooseAction(page: Page, name: string) {
	await properties(page).getByRole('button', { name: 'More', exact: true }).click();
	await page.getByRole('menuitem', { name, exact: true }).click();
}

/** Send MCP tool calls the way the Rust server does, and read Studio's replies. */
export async function mcpClient(page: Page) {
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
	return async (id: string, name: string, args: unknown): Promise<unknown> => {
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
}

/** Click a catalog entry. Its group may be closed, so search for it, then leave the search empty. */
async function clickEntry(page: Page, name: string, entry: Locator): Promise<void> {
	const search = leftColumn(page).getByRole('searchbox');
	await search.fill(name);
	// Desktop, the first group, can have a widget of the same name.
	await entry.last().click();
	await search.fill('');
}
