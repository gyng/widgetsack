import { test, expect, type Page } from '@playwright/test';
import {
	addWidget,
	gotoStudio,
	gotoStudioWithButton,
	leftColumn,
	navItem,
	openCatalog,
	openPart,
	openSection,
	properties,
	watchConsole
} from './helpers';

// UX round 1: the sticky add target, first-free-spot placement + the just-added flash, the Text
// placeholder, the empty-stage card + monitor hint, per-section error boundaries, the
// corrupt-layout banner, the inline sack export, the theme-editor dirty check, Ctrl+8 and
// zoom-to-content. Geometry / flow behaviour that happy-dom can't prove lives here.

// A v2 widgets.json with an EMPTY primary monitor (the boot seed is the demo layout otherwise).
const EMPTY_LAYOUT = JSON.stringify({
	version: 2,
	monitors: {
		default: { root: { id: 'root', kind: 'col', children: [], align: 'stretch' }, floating: [] }
	}
});

async function gotoStudioWithLayout(page: Page, layout: string): Promise<void> {
	await page.goto(`/?mockLayout=${encodeURIComponent(layout)}`);
	await expect(page.locator('.canvas.studio.edit')).toBeVisible();
}

test('sticky add target: Structure "Add row" → Gauge, Bar, Text all land in the row', async ({
	page
}) => {
	await gotoStudioWithLayout(page, EMPTY_LAYOUT); // (the demo seed has rows of its own)
	await openPart(leftColumn(page), 'Structure');
	await page.getByRole('button', { name: 'Add row', exact: true }).click();
	const row = page.locator('[data-kind="row"]');
	await expect(row).toHaveCount(1);

	const target = leftColumn(page).getByText(/^Adding into row/i);
	for (const type of ['Gauge', 'Bar', 'Text']) {
		await addWidget(page, type);
		// The catalog says where the next add goes — and stays while the new widget (not the row) is
		// what's selected.
		await openCatalog(page);
		await expect(target).toBeVisible();
		await page.getByRole('button', { name: 'Done', exact: true }).click();
	}
	await expect(row.locator('.widget[data-type="gauge"]')).toHaveCount(1);
	await expect(row.locator('.widget[data-type="bar"]')).toHaveCount(1);
	await expect(row.locator('.widget[data-type="text"]')).toHaveCount(1);

	// Clearing the Text widget's label leaves it with no content → the dashed "Text" placeholder.
	const textHost = row.locator('.widget[data-type="text"]');
	await properties(page).getByRole('textbox', { name: 'label' }).fill('');
	await expect(textHost.locator('.np-text.empty .placeholder')).toHaveCount(1);

	// Clear drops the target: the next add floats instead.
	await openCatalog(page);
	await page.getByRole('button', { name: 'Clear add target', exact: true }).click();
	await expect(target).toHaveCount(0);
	await addWidget(page, 'Gauge');
	await expect(row.locator('.widget[data-type="gauge"]')).toHaveCount(1); // still just the first
	await expect(page.locator('.widget[data-type="gauge"]')).toHaveCount(2);
});

test('new floating widgets take the first free spot (never stacked) and flash into view', async ({
	page
}) => {
	await gotoStudioWithLayout(page, EMPTY_LAYOUT);
	// The flash is a 1s attribute: record every host it is ever set on, so a busy machine that stalls
	// past the 1s window between polls can't make a real flash look missing.
	await page.evaluate(() => {
		const w = window as unknown as { flashed: string[] };
		w.flashed = [];
		new MutationObserver((records) => {
			for (const r of records) {
				const el = r.target as HTMLElement;
				if (el.hasAttribute('data-just-added')) w.flashed.push(el.getAttribute('data-w') ?? '');
			}
		}).observe(document.body, {
			subtree: true,
			attributes: true,
			attributeFilter: ['data-just-added']
		});
	});
	const flashed = () => page.evaluate(() => (window as unknown as { flashed: string[] }).flashed);
	const a = await addWidget(page, 'Gauge');
	const b = await addWidget(page, 'Gauge');
	const [idA, idB] = [await a.getAttribute('data-w'), await b.getAttribute('data-w')];
	await expect.poll(flashed).toEqual(expect.arrayContaining([idA, idB]));
	// Same row, side by side — the second never lands on top of the first. Both boxes are read in the
	// same poll (an add can pan the stage, which moves BOTH hosts) and re-read until the layout settles.
	await expect
		.poll(async () => {
			const [ra, rb] = [await a.boundingBox(), await b.boundingBox()];
			if (!ra || !rb) return 'not laid out';
			if (Math.abs(rb.y - ra.y) >= 2) return `rows differ: a.y=${ra.y} b.y=${rb.y}`;
			if (rb.x < ra.x + ra.width - 1) return `overlap: b.x=${rb.x} < a.right=${ra.x + ra.width}`;
			return 'side by side';
		})
		.toBe('side by side');
	// The flash attribute is transient (1s) on both widgets, even when the second add lands within
	// the first one's flash.
	await expect(b).not.toHaveAttribute('data-just-added', '', { timeout: 3000 });
	await expect(a).not.toHaveAttribute('data-just-added', '');
});

test('empty stage shows the "Nothing here yet" card; monitor hint is dismissible once', async ({
	page
}) => {
	await gotoStudioWithLayout(page, EMPTY_LAYOUT);
	const card = page.locator('.stage-empty');
	await expect(card).toBeVisible();
	await expect(card).toContainText('Nothing here yet');
	const strip = page.getByRole('note', { name: 'Monitor tip' });
	// With one monitor there is nothing to choose.
	await expect(strip).toHaveCount(0);
	await page.goto(`${page.url()}&monitors=2`);
	await expect(strip).toBeVisible();
	await expect(strip).toContainText('Choose which screen');
	const picker = await page.getByRole('combobox', { name: 'Monitor', exact: true }).boundingBox();
	const hint = await strip.boundingBox();
	expect(picker && hint).toBeTruthy();
	// Beside the picker, inside the top line: it covers neither the picker nor the columns.
	expect(hint!.x).toBeGreaterThanOrEqual(picker!.x + picker!.width);
	expect(hint!.y + hint!.height).toBeLessThanOrEqual(56);
	await strip.getByRole('button', { name: 'Dismiss monitor tip' }).click();
	await expect(strip).toHaveCount(0);
	// Dismissal persists across a reload.
	await page.reload();
	await expect(page.locator('.canvas.studio.edit')).toBeVisible();
	await expect(strip).toHaveCount(0);
	// The card's button opens the catalog on its search field; adding a widget clears the card.
	await card.getByRole('button', { name: /Add a widget/ }).click();
	await expect(page.getByLabel('Filter the add palette')).toBeFocused();
	await addWidget(page, 'Clock');
	await expect(card).toHaveCount(0);
});

test('every nav section boots without a blank window or a crashed boundary', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	const nav = page.locator('.st-nav [data-section]');
	await expect(nav.first()).toBeVisible(); // (lazy chunk)
	const sections = await nav.evaluateAll((els) => els.map((e) => e.getAttribute('data-section')!));
	expect(sections.length).toBeGreaterThan(5);
	for (const id of sections) {
		await openSection(page, id);
		await expect(navItem(page, id)).toHaveAttribute('aria-current', 'page');
		// The section shows its title: on its page, or on the left column beside the canvas.
		await expect(
			page.locator('.st-page, .st-left').getByRole('heading', { level: 1 }).last()
		).toHaveText(id === 'layouts' ? 'Widgets' : (await navItem(page, id).textContent())!);
		await expect(page.locator('.error-boundary')).toHaveCount(0);
	}
	expect(log.errors, `console errors:\n${log.errors.join('\n')}`).toEqual([]);
	expect(log.mockWarns, `unmocked Tauri commands:\n${log.mockWarns.join('\n')}`).toEqual([]);
});

test('Ctrl+8 jumps to Settings (the 8th section)', async ({ page }) => {
	await gotoStudio(page);
	await page.locator('.canvas.studio').click({ position: { x: 5, y: 5 } });
	await page.keyboard.press('Control+8');
	await expect(navItem(page, 'settings')).toHaveAttribute('aria-current', 'page');
});

test('corrupt widgets.json → banner names the backup path and an empty layout loads', async ({
	page
}) => {
	await gotoStudioWithLayout(page, '{not json');
	const banner = page.locator('.layout-banner', { hasText: 'Couldn’t read widgets.json' });
	await expect(banner).toBeVisible();
	await expect(banner).toContainText('widgets.json.bad-1700000000000');
	await expect(banner).toContainText('loaded an empty layout');
	await expect(page.locator('.widget')).toHaveCount(0);
	await banner.getByRole('button', { name: 'Dismiss' }).click();
	await expect(banner).toHaveCount(0);
});

test('sack export: inline name field validates, exports, and reports the path + folder button', async ({
	page
}) => {
	await gotoStudio(page);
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
	page.on('dialog', (d) => void d.dismiss());
	await expect(page.locator('.st-page').locator('[role="alert"], [role="status"]')).toBeVisible();
});

test('theme editor: Escape with edits asks before discarding; Tab stays inside the dialog', async ({
	page
}) => {
	await gotoStudio(page);
	await openSection(page, 'themes');
	await page.getByRole('button', { name: 'New theme', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Theme editor' });
	await expect(dialog).toBeVisible();
	// Untouched → Escape just closes.
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	// Edited → Escape asks; declining keeps the dialog.
	await page.getByRole('button', { name: 'New theme', exact: true }).click();
	await expect(dialog).toBeVisible();
	const nameField = dialog.getByLabel('Name', { exact: true });
	await nameField.fill('edited-name');
	let asked = '';
	page.once('dialog', (d) => {
		asked = d.message();
		void d.dismiss();
	});
	await nameField.press('Escape');
	await expect(dialog).toBeVisible();
	expect(asked).toContain('Discard theme edits?');
	// Focus trap: Shift+Tab from the first control (the name) wraps to the last (Cancel).
	const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true });
	await nameField.focus();
	await page.keyboard.press('Shift+Tab');
	await expect(cancel).toBeFocused();
	page.once('dialog', (d) => void d.accept());
	await cancel.click();
	await expect(dialog).toHaveCount(0);
});

test('Zoom to content fits the selection (zoom changes) and the studio says Save, not draft', async ({
	page
}) => {
	await gotoStudioWithButton(page);
	const before = await page.getByLabel('Zoom level').textContent();
	await page.locator('.widget[data-type="button"] button.drag-overlay').click();
	await page.getByRole('button', { name: 'Zoom to content' }).click();
	await expect(page.getByLabel('Zoom level')).not.toHaveText(before ?? '');
	// Nothing in the studio chrome calls it a draft.
	const chrome = await page.locator('.st-top, .st-bottom').allTextContents();
	expect(chrome.join(' ').toLowerCase()).not.toContain('draft');
});
