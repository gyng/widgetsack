import { test, expect } from '@playwright/test';
import {
	addWidget,
	gotoStudio,
	leftColumn,
	navItem,
	openPart,
	openSection,
	properties,
	studioPage,
	watchConsole
} from './helpers';

// Boot + the canonical template-geometry regression. Layout geometry the happy-dom unit tests can't do
// (no layout engine) is asserted here in a real browser via the dev Tauri mock.

test('studio boots clean: chrome renders, no console errors, no unmocked commands', async ({
	page
}) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	// The whole chrome is gated behind editMode — assert it actually rendered (guards the regression
	// where setEditModeImmediate never fires and the studio shows a bare canvas).
	await expect(page.locator('.st-top')).toBeVisible();
	await expect(leftColumn(page).getByRole('tree', { name: 'Layout outline' })).toBeVisible();
	await expect(page.getByRole('navigation', { name: 'Studio sections' })).toBeVisible();
	await expect(page.locator('.st-bottom')).toBeVisible();
	expect(log.errors, `console errors:\n${log.errors.join('\n')}`).toEqual([]);
	// Self-policing: a new boot-time Tauri command that the dev mock doesn't answer must fail the suite
	// here, not silently return null and corrupt a later test.
	expect(log.mockWarns, `unmocked Tauri commands:\n${log.mockWarns.join('\n')}`).toEqual([]);
});

test('the bottom line stays on every page while the canvas controls leave with the canvas', async ({
	page
}) => {
	await gotoStudio(page);
	const footer = page.locator('.st-bottom');
	const nav = page.getByRole('navigation', { name: 'Studio sections' });
	const undo = footer.getByRole('button', { name: 'Undo', exact: true });
	await expect(undo).toBeVisible();
	const before = await nav.boundingBox();
	await openSection(page, 'sensors');
	await expect(footer.getByRole('status')).toHaveText('Saved');
	await expect(undo).toHaveCount(0);
	// The navigation does not move, and the page ends at the bottom line.
	expect(await nav.boundingBox()).toEqual(before);
	const panel = (await studioPage(page).boundingBox())!;
	expect(panel.y + panel.height).toBe((await footer.boundingBox())!.y);
	await openSection(page, 'layouts');
	await expect(undo).toBeVisible();
});

test('Clock (JP weekday): analog icon stays visible (fill meter) + date row is one line', async ({
	page
}) => {
	await gotoStudio(page);
	await openSection(page, 'widget-designer');
	await page.getByRole('button', { name: 'Clock (JP weekday)', exact: true }).click();

	// The analog clock is a FILL meter; this guards the regression where halign:'left' collapsed its
	// width to 0 and it vanished — it must render with a real box.
	const dial = page.locator('.analog-clock').first();
	await expect(dial).toBeVisible();
	await expect(dial.locator('.np-clock-face')).toHaveCSS('border-top-width', '2px');
	await expect(dial.locator('.np-clock-minute')).toHaveCSS('width', '2px');
	const box = await dial.boundingBox();
	expect(box, 'analog clock has a layout box').not.toBeNull();
	expect((box?.width ?? 0) > 8 && (box?.height ?? 0) > 8, 'analog dial not collapsed').toBeTruthy();

	// The cluster's four digital clocks (time · weekday · date · month) rendered…
	const clocks = page.locator('.np-clock');
	await expect(clocks).toHaveCount(4);

	// …and the last two (date + month) share ONE row, adjacent — the content-basis fix (was spaced /
	// wrapped before). DOM order is time, weekday, date, month.
	const rects = await clocks.evaluateAll((els) =>
		els.map((e) => {
			const r = e.getBoundingClientRect();
			return { x: r.x, y: r.y };
		})
	);
	const date = rects[2];
	const month = rects[3];
	expect(Math.abs(date.y - month.y), 'date + month on the same row').toBeLessThan(24);
	expect(month.x, 'month sits to the right of the day-of-month').toBeGreaterThan(date.x);
});

test('Sensors pane: each sensor says whether it stays active after the studio closes', async ({
	page
}) => {
	await gotoStudio(page);
	// A fresh Gauge binds cpu.total — so that sensor must read as kept-alive-by-a-widget.
	await addWidget(page, 'Gauge');

	await openSection(page, 'sensors');
	await expect(navItem(page, 'sensors')).toHaveAttribute('aria-current', 'page');
	// The legend gives the at-a-glance answer.
	await expect(
		studioPage(page).getByText(/\d+ in use · \d+ always on · \d+ on demand/)
	).toBeVisible();

	const filter = page.getByRole('searchbox', { name: 'Filter sensors' });
	const row = (id: string) => page.locator(`[data-sensor-row="${id}"]`);

	// Bound to the gauge: it stays sampled because a widget uses it.
	await filter.fill('cpu.total');
	await expect(row('cpu.total')).toContainText('In use');

	// A cheap system sensor that nothing uses: still sampled.
	await filter.fill('cpu.cores.logical');
	await expect(row('cpu.cores.logical')).toContainText('Always on');

	// Sampled only on demand, and no widget asks: it stops when the studio closes.
	await filter.fill('net.linkspeed.rx');
	await expect(row('net.linkspeed.rx')).toContainText('On demand');
});

test('analog clock line thickness is editable without changing its box', async ({ page }) => {
	await gotoStudio(page);
	const widget = await addWidget(page, 'Analog Clock');
	const original = await widget.boundingBox();
	await openPart(properties(page), 'Appearance');
	const thickness = page.getByRole('spinbutton', { name: 'line thickness (px)', exact: true });
	await thickness.fill('2');
	await thickness.press('Tab');
	await expect(widget.locator('.np-clock-face')).toHaveCSS('border-top-width', '2px');
	await expect(widget.locator('.np-clock-minute')).toHaveCSS('width', '2px');
	const next = await widget.boundingBox();
	expect(next!.width).toBeCloseTo(original!.width, 1);
	expect(next!.height).toBeCloseTo(original!.height, 1);
	await thickness.fill('0');
	await thickness.press('Tab');
	await expect(widget.locator('.np-analog-clock')).toHaveCSS('--clock-line-width', '');
});

test('tab navigation switches directly without capturing whole-window fade snapshots', async ({
	page
}) => {
	await page.addInitScript(() => {
		const state = window as unknown as { sectionTransitions: number };
		state.sectionTransitions = 0;
		const original = document.startViewTransition.bind(document);
		document.startViewTransition = ((...args: Parameters<typeof document.startViewTransition>) => {
			state.sectionTransitions++;
			return Reflect.apply(original, document, args);
		}) as typeof document.startViewTransition;
	});
	await gotoStudio(page);
	for (const id of ['settings', 'plugins', 'sensors', 'layouts']) {
		await openSection(page, id);
		await expect(navItem(page, id)).toHaveAttribute('aria-current', 'page');
	}
	await page.keyboard.press('Control+8');
	await expect(navItem(page, 'settings')).toHaveAttribute('aria-current', 'page');
	await page.keyboard.press('Control+1');
	await expect(navItem(page, 'layouts')).toHaveAttribute('aria-current', 'page');
	await page.keyboard.press('Control+Tab');
	await expect(navItem(page, 'widget-designer')).toHaveAttribute('aria-current', 'page');
	expect(
		await page.evaluate(
			() => (window as unknown as { sectionTransitions: number }).sectionTransitions
		)
	).toBe(0);
});
