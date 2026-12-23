import { test, expect, type Locator } from '@playwright/test';
import {
	gotoStudio,
	leftColumn,
	navItem,
	openPart,
	openSection,
	previewTemplate,
	properties,
	studioPage
} from './helpers';

// Studio shell: section switching in the left column, leaving a read-only preview that way, and two panels
// that work without a backend (Settings autostart, Themes editor). Real-browser state transitions the
// unit tests skip.

test('navigation switches sections and marks the active one', async ({ page }) => {
	await gotoStudio(page);
	const title = (scope: Locator) => scope.getByRole('heading', { level: 1 });
	const outline = page.getByRole('tree', { name: 'Layout outline' });

	// Layout is the default section: the outline on the left, the properties on the right.
	await expect(navItem(page, 'layouts')).toHaveAttribute('aria-current', 'page');
	await expect(outline).toBeVisible();
	await expect(properties(page)).toBeVisible();

	// My widgets takes over the left column.
	await openSection(page, 'widget-designer');
	await expect(navItem(page, 'widget-designer')).toHaveAttribute('aria-current', 'page');
	await expect(title(leftColumn(page))).toHaveText('My widgets');
	await expect(outline).toHaveCount(0);

	// Sensors is a full page; the properties are gone.
	await openSection(page, 'sensors');
	await expect(navItem(page, 'sensors')).toHaveAttribute('aria-current', 'page');
	await expect(title(studioPage(page))).toHaveText('Sensors');
	await expect(properties(page)).toHaveCount(0);

	// Settings, with the monitor's facts. Only one section is ever marked.
	await openSection(page, 'settings');
	await expect(navItem(page, 'settings')).toHaveAttribute('aria-current', 'page');
	await expect(title(studioPage(page))).toHaveText('Settings');
	await expect(studioPage(page)).toContainText('Monitor');
	await expect(page.locator('.st-nav [aria-current="page"]')).toHaveCount(1);
});

test('a navigation click leaves a read-only template preview (no dead modal)', async ({ page }) => {
	await gotoStudio(page);
	await previewTemplate(page, 'Network');

	// The read-only preview banner shows; the designer section is the active one.
	await expect(page.locator('.def-banner')).toContainText('Previewing');
	await expect(navItem(page, 'widget-designer')).toHaveAttribute('aria-current', 'page');

	// The navigation is no longer a dead modal: clicking a section leaves the preview (nothing to save) and
	// switches there — instead of the old confusing no-op.
	await openSection(page, 'sensors');
	await expect(navItem(page, 'sensors')).toHaveAttribute('aria-current', 'page');
	await expect(page.locator('.def-banner')).toHaveCount(0);

	// And the def-banner's own Close still works as the explicit exit.
	await previewTemplate(page, 'Network');
	await expect(page.locator('.def-banner')).toContainText('Previewing');
	await page.locator('.def-banner button', { hasText: 'Close' }).click();
	await expect(page.locator('.def-banner')).toHaveCount(0);
});

test('Settings: launch-at-login starts off and reverts after toggle (mock reports it disabled)', async ({
	page
}) => {
	await gotoStudio(page);
	await openSection(page, 'settings');
	const cb = studioPage(page).getByRole('checkbox', { name: /^Open at login/ });
	await expect(cb).toBeEnabled();
	await expect(cb).not.toBeChecked();
	// Toggling flips optimistically, then reconciles with the OS state (mock is_enabled=false) → reverts.
	await cb.click();
	await expect(cb).not.toBeChecked();
});

test('Settings: About shows the widgetsack mascot (asset actually loads)', async ({ page }) => {
	await gotoStudio(page);
	await openSection(page, 'settings');
	await openPart(studioPage(page), 'About');
	const mascot = studioPage(page).getByRole('img', { name: /mascot/ });
	await expect(mascot).toBeVisible();
	// Not just an <img> in the DOM — the bundled PNG decoded (naturalWidth > 0), so the import resolved.
	await expect
		.poll(() => mascot.evaluate((img) => (img as HTMLImageElement).naturalWidth))
		.toBeGreaterThan(0);
});

test('Themes: New theme opens the CSS editor (seeded default) and closes', async ({ page }) => {
	await gotoStudio(page);
	await openSection(page, 'themes');
	// No theme is selected under the mock, so the action offers a new one.
	await studioPage(page).getByRole('button', { name: 'New theme', exact: true }).click();
	const ed = page.getByRole('dialog', { name: 'Theme editor' });
	await expect(ed).toBeVisible();
	// The CSS editor (lazy CodeMirror, class te-css) mounts, seeded with the default :root tokens since
	// load_theme → null under the mock. CodeMirror renders the doc text into the DOM.
	await expect(ed.locator('.te-css')).toBeVisible();
	await expect(ed).toContainText('--np-accent');
	await ed.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect(ed).toHaveCount(0);
});

test('Background: picking a colour renders the wallpaper layer behind the widgets', async ({
	page
}) => {
	await gotoStudio(page);
	await openSection(page, 'background');
	const panel = studioPage(page);
	await expect(panel.getByRole('heading', { name: 'Background', exact: true })).toBeVisible();
	// No background yet → no layer painted.
	await expect(page.locator('.canvas .bg-layer')).toHaveCount(0);
	// Choose the colour kind, then set a colour → the background layer paints a fill behind .world's
	// widgets (the layer lives inside .world, before any widget).
	await panel.getByRole('combobox', { name: 'Type', exact: true }).click();
	await page.getByRole('option', { name: 'Color', exact: true }).click();
	await panel.getByLabel('Color', { exact: true }).fill('#123456');
	const fill = page.locator('.canvas .world .bg-layer .bg-fill');
	await expect(fill).toBeVisible();
	await expect(fill).toHaveCSS('background-color', 'rgb(18, 52, 86)');
	// Remove it again → the layer is gone.
	await panel.getByRole('button', { name: 'Remove background', exact: true }).click();
	await expect(page.locator('.canvas .bg-layer')).toHaveCount(0);
});
