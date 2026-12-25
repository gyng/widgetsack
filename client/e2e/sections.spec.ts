import { expect, test } from '@playwright/test';
import {
	gotoStudio,
	leftColumn,
	navItem,
	openCatalog,
	openSection,
	previewTemplate,
	properties,
	settingsPage,
	studioPage,
	watchConsole
} from './helpers';

test('studio boots clean and every section opens inside a frame that does not move', async ({
	page
}) => {
	const log = watchConsole(page);
	// Sections switch directly: no whole-window fade snapshots.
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

	// A borderless window: the top line is the drag region and carries the window controls.
	const top = page.locator('.st-top');
	expect(await top.getAttribute('data-tauri-drag-region')).not.toBeNull();
	for (const name of ['Minimize', 'Maximize or restore', 'Close'])
		await expect(top.getByRole('button', { name, exact: true })).toBeVisible();

	const outline = page.getByRole('tree', { name: 'Layout outline' });
	await expect(navItem(page, 'layouts')).toHaveAttribute('aria-current', 'page');
	await expect(outline).toBeVisible();
	await expect(properties(page)).toBeVisible();
	const labels = page.locator('.st-nav .st-item-name');
	expect(
		await labels.evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth).length)
	).toBe(0);

	const nav = page.getByRole('navigation', { name: 'Studio sections' });
	const footer = page.locator('.st-bottom');
	const undo = footer.getByRole('button', { name: 'Undo', exact: true });
	await expect(undo).toBeVisible();
	const frame = async () => [await nav.boundingBox(), await footer.boundingBox()];
	const before = await frame();
	const TITLES: Record<string, string> = { layouts: 'Widgets', settings: 'General' };
	const sections = await page
		.locator('.st-nav [data-section]')
		.evaluateAll((els) => els.map((el) => el.getAttribute('data-section')!));
	expect(sections.length).toBeGreaterThan(5);
	for (const id of [...sections, 'layouts']) {
		await openSection(page, id);
		await expect(navItem(page, id)).toHaveAttribute('aria-current', 'page');
		await expect(page.locator('.st-nav [aria-current="page"]')).toHaveCount(1);
		// The section shows its title: on its page, or on the left column beside the canvas.
		await expect(
			page.locator('.st-page, .st-left').getByRole('heading', { level: 1 }).last()
		).toHaveText(TITLES[id] ?? (await navItem(page, id).textContent())!);
		await expect(page.locator('.error-boundary')).toHaveCount(0);
		await expect(footer.getByRole('status')).toBeVisible();
		expect(await frame(), id).toEqual(before);
		const canvas = ['layouts', 'widget-designer'].includes(id);
		await expect(undo).toHaveCount(canvas ? 1 : 0);
		if (!canvas) {
			await expect(properties(page)).toHaveCount(0);
			const box = (await studioPage(page).boundingBox())!;
			expect(box.y + box.height, id).toBe(before[1]!.y);
		}
	}
	await expect(outline).toBeVisible();

	for (const [keys, id] of [
		['Control+9', 'settings'],
		['Control+1', 'layouts'],
		['Control+Tab', 'widget-designer']
	]) {
		await page.keyboard.press(keys);
		await expect(navItem(page, id)).toHaveAttribute('aria-current', 'page');
	}
	expect(
		await page.evaluate(
			() => (window as unknown as { sectionTransitions: number }).sectionTransitions
		)
	).toBe(0);
	expect(log.errors, `console errors:\n${log.errors.join('\n')}`).toEqual([]);
	// A new boot-time Tauri command that the dev mock doesn't answer must fail here, not silently
	// return null and corrupt a later test.
	expect(log.mockWarns, `unmocked Tauri commands:\n${log.mockWarns.join('\n')}`).toEqual([]);
});

test('Add shows the catalog beside the list, and a section change leaves a read-only preview', async ({
	page
}) => {
	await gotoStudio(page);
	const catalog = await openCatalog(page);
	const left = leftColumn(page);
	const tree = left.getByRole('tree', { name: 'Layout outline' });
	// Section shortcuts are for the page, not for a text field.
	await expect(tree).toBeVisible();
	await catalog.getByLabel('Filter the add palette').blur();
	await page.keyboard.press('Control+3');
	await expect(page.getByRole('heading', { name: 'Themes', level: 1 })).toBeVisible();
	await page.keyboard.press('Control+1');
	await expect(tree).toBeVisible();

	// A template preview from the catalog offers nothing that edits it.
	await openCatalog(page);
	await catalog.getByRole('button', { name: 'Network section', exact: true }).click();
	await catalog.getByRole('button', { name: '1 more like Network speed', exact: true }).click();
	await page
		.getByRole('button', { name: /Preview/ })
		.last()
		.click();
	const banner = page.locator('.def-banner');
	await expect(banner).toContainText('Previewing');
	await expect(leftColumn(page)).toContainText('Read-only');
	await expect(left.getByRole('button', { name: 'Add widget', exact: true })).toHaveCount(0);
	await expect(left.getByRole('tree')).toHaveCount(0);

	// The navigation is no dead modal: a section leaves the preview, as its own Close does.
	await openSection(page, 'sensors');
	await expect(navItem(page, 'sensors')).toHaveAttribute('aria-current', 'page');
	await expect(banner).toHaveCount(0);
	await previewTemplate(page, 'Network speed');
	await expect(banner).toContainText('Previewing');
	await banner.getByRole('button', { name: 'Close' }).click();
	await expect(banner).toHaveCount(0);
});

test('Settings applies its switches and keeps the layer and GPU limits over a reload', async ({
	page
}) => {
	await gotoStudio(page);
	await openSection(page, 'themes');
	await expect(page.getByRole('heading', { name: 'GPU', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Overdrive GPU Always moving' })).toBeVisible();
	await page.getByRole('button', { name: 'Limit them in Settings.' }).click();
	const panel = studioPage(page);
	const pages = [
		[
			'GPU effects',
			[
				['Frame rate', '30 fps', '10 fps'],
				['Resolution', '75%', '25%']
			]
		]
	] as const;
	await expect(panel.getByLabel('Frame rate')).toBeVisible();

	await settingsPage(page, 'General');
	// The mock's OS keeps login start off, so the optimistic tick reverts.
	const login = panel.getByRole('checkbox', { name: /^Open at login/ });
	await expect(login).toBeEnabled();
	await expect(login).not.toBeChecked();
	await login.click();
	await expect(login).not.toBeChecked();

	const layer = (name: string) => panel.getByRole('radio', { name, exact: true });
	// A new install starts on the desktop.
	await expect(layer('On desktop')).toBeChecked();
	await layer('Below windows').check();
	for (const [title, choices] of pages) {
		await settingsPage(page, title);
		for (const [name, before, option] of choices) {
			const select = panel.getByLabel(name);
			await expect(select).toHaveText(before);
			await select.click();
			await page.getByRole('option', { name: option, exact: true }).click();
		}
	}
	await page.reload();
	await expect(page.locator('.canvas.studio.edit')).toBeVisible();
	await openSection(page, 'settings');
	await expect(layer('Below windows')).toBeChecked();
	for (const [title, choices] of pages) {
		await settingsPage(page, title);
		for (const [name, , option] of choices) await expect(panel.getByLabel(name)).toHaveText(option);
	}

	await settingsPage(page, 'About');
	// Not just an <img> in the DOM: the bundled PNG decoded.
	const mascot = panel.getByRole('img', { name: /mascot/ });
	await expect
		.poll(() => mascot.evaluate((img) => (img as HTMLImageElement).naturalWidth))
		.toBeGreaterThan(0);
	// The stage's menu has nothing to act on here.
	await panel.click({ button: 'right', position: { x: 5, y: 5 } });
	await expect(page.locator('.ctx')).toHaveCount(0);
});

test('Background: a colour paints behind the widgets until it is removed', async ({ page }) => {
	await gotoStudio(page);
	await openSection(page, 'background');
	const panel = studioPage(page);
	const layer = page.locator('.canvas .world .bg-layer');
	await expect(panel.getByRole('heading', { name: 'Background', exact: true })).toBeVisible();
	await expect(layer).toHaveCount(0);
	await panel.getByRole('radio', { name: 'Color', exact: true }).check();
	await panel.locator('input[type="color"]').fill('#123456');
	await expect(layer.locator('.bg-fill')).toHaveCSS('background-color', 'rgb(18, 52, 86)');
	await panel.getByRole('button', { name: 'Remove background', exact: true }).click();
	await expect(layer).toHaveCount(0);
});

test('a page covers the layout from the start, also from one Settings tab to the next', async ({
	page
}) => {
	await gotoStudio(page);
	await openSection(page, 'settings');
	const seen = await page.evaluate(async () => {
		const tab = [...document.querySelectorAll<HTMLElement>('.st-left button')].find(
			(button) => button.textContent === 'Shortcuts'
		)!;
		tab.click();
		const opacity: string[] = [];
		for (let frame = 0; frame < 6; frame++) {
			await new Promise(requestAnimationFrame);
			opacity.push(getComputedStyle(document.querySelector('.st-page')!).opacity);
		}
		return opacity;
	});
	await expect(page.getByRole('heading', { name: 'Shortcuts', level: 1 })).toBeVisible();
	expect(new Set(seen)).toEqual(new Set(['1']));
});

test('Saved and shared exports the layout, and says where the file is', async ({ page }) => {
	await gotoStudio(page);
	await openSection(page, 'sacks');
	const panel = studioPage(page);
	await panel.getByLabel('Layout name').fill('My desk');
	await panel.getByRole('button', { name: 'Export layout', exact: true }).click();
	await expect(panel.getByRole('status')).toHaveText(
		'Exported to C:/mock/Downloads/My desk.layout.json'
	);
});

test('the wheel scrolls a page and zooms only the stage', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 500 });
	await gotoStudio(page);
	const zoom = () =>
		page.locator('.world').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);
	await page.getByRole('button', { name: 'Settings', exact: true }).click();
	const pane = page.locator('.st-page');
	await settingsPage(page, 'Shortcuts');
	await expect(pane.getByText('Reset all shortcuts')).toBeAttached(); // loaded, so there is something to scroll
	await pane.hover();
	const before = await zoom(); // opening a page refits the stage
	await page.mouse.wheel(0, 200);
	await expect
		.poll(() =>
			pane.evaluate((el) =>
				Math.max(el.scrollTop, ...[...el.querySelectorAll('*')].map((e) => e.scrollTop))
			)
		)
		.toBeGreaterThan(0);
	expect(await zoom()).toBeCloseTo(before, 5);
});

test('Settings opens one page at a time, each from its top', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 500 });
	await gotoStudio(page);
	await openSection(page, 'settings');
	const pane = page.locator('.st-page');
	const title = pane.getByRole('heading', { level: 1 });
	await expect(title).toHaveText('General');
	// Where a Mac has its menu bar, Windows has the tray.
	await settingsPage(page, 'Tray');
	await expect(pane.getByRole('list', { name: 'Show in the tray' })).toContainText(
		'Movie nightButton, right-click menu'
	);
	await pane.getByRole('combobox', { name: 'Add to the tray' }).click();
	await page.getByText('Keep awake', { exact: true }).last().click();
	await expect(pane.getByRole('checkbox', { name: 'Its own tray icon' })).toBeChecked();
	const cup = pane.getByLabel('Show Keep awake, own icon');
	await cup.uncheck();
	await settingsPage(page, 'General');
	await settingsPage(page, 'Tray');
	await expect(cup).not.toBeChecked();
	await expect(pane.getByRole('list', { name: 'Only in the tray' })).toContainText('Keep awake');
	await settingsPage(page, 'General');
	await settingsPage(page, 'Shortcuts');
	await pane.getByText('Reset all shortcuts').scrollIntoViewIfNeeded();
	await settingsPage(page, 'Help');
	await expect(title).toHaveText('Help');
	await expect(title).toBeInViewport();
	await openSection(page, 'layouts');
	await expect(page.getByRole('navigation', { name: 'Settings pages' })).toHaveCount(0);
});

test('clearing the monitor is offered where its widgets are, and can be undone', async ({
	page
}) => {
	await gotoStudio(page);
	const widgets = page.locator('.world .widget');
	const before = await widgets.count();
	expect(before).toBeGreaterThan(0);
	page.on('dialog', (dialog) => dialog.accept());
	const clear = page.getByRole('button', { name: 'Clear this monitor' });
	await clear.click();
	await expect(widgets).toHaveCount(0);
	await expect(clear).toHaveCount(0);
	await page.getByRole('button', { name: 'Undo', exact: true }).click();
	await expect(widgets).toHaveCount(before);
});

test('a wide window lists the widgets beside the navigation, a small one under it', async ({
	page
}) => {
	await page.setViewportSize({ width: 1600, height: 900 });
	await gotoStudio(page);
	const nav = page.getByRole('navigation', { name: 'Studio sections' });
	const title = leftColumn(page).getByRole('heading', { name: 'Widgets' });
	const box = async (of: typeof nav) => (await of.boundingBox())!;
	const last = nav.getByRole('button', { name: 'Saved and shared' });
	await expect.poll(async () => (await box(title)).y < (await box(last)).y).toBe(true);
	expect((await box(title)).x).toBeGreaterThan((await box(last)).x + (await box(last)).width);
	const stage = async () => (await box(page.locator('.canvas.studio'))).x;
	expect(await stage()).toBeGreaterThan((await box(title)).x + 200);
	await page.setViewportSize({ width: 1280, height: 900 });
	await expect.poll(async () => (await box(title)).y > (await box(last)).y).toBe(true);
	expect(await stage()).toBe(264);
});
