import { test, expect } from '@playwright/test';
import { gotoStudio, openSection, addWidget, studioPage } from './helpers';

// Full chrome theming + the custom (borderless) title bar. Real-browser checks: picking a theme must
// repaint the STUDIO CHROME (not just the widgets), and the studio must draw its own title bar with
// window controls instead of relying on an OS frame.

/** The computed background of the studio's full-window backdrop (`.app.studio`). */
function studioBg(page: import('@playwright/test').Page) {
	return page.evaluate(() => {
		const el = document.querySelector('.app.studio');
		return el ? getComputedStyle(el).backgroundColor : '';
	});
}

test('the theme picker lists grouped built-ins and the user section', async ({ page }) => {
	await gotoStudio(page);
	await openSection(page, 'themes');
	// Grouped headers + a representative preset from two groups.
	const panel = studioPage(page);
	await expect(panel.getByRole('heading', { name: 'Classic', exact: true })).toBeVisible();
	await expect(panel.getByRole('heading', { name: 'Dark', exact: true })).toBeVisible();
	const original = panel.getByRole('button', { name: 'Original', exact: true });
	const dracula = panel.getByRole('button', { name: 'Dracula', exact: true });
	await expect(original).toBeVisible();
	await expect(dracula).toBeVisible();

	// Each card is painted in its own theme's surface color, so the gallery is easy to scan.
	const surface = (card: typeof original) =>
		card.locator('..').evaluate((el) => getComputedStyle(el).backgroundColor);
	expect(await surface(dracula)).toBe('rgb(40, 42, 54)');
	expect(await surface(original)).not.toBe(await surface(dracula));
});

test('picking a light built-in flips the whole studio chrome light', async ({ page }) => {
	await gotoStudio(page);
	const before = await studioBg(page); // dark default (#0b0b0e)

	await openSection(page, 'themes');
	await page.getByRole('button', { name: 'Solarized Light', exact: true }).click();

	// The chrome backdrop must actually change (themes drive --ui-bg, not just the widget tokens)…
	await expect.poll(() => studioBg(page)).not.toBe(before);
	// …and become light (sum of channels high) — proving a light theme yields a light studio.
	const after = await studioBg(page);
	const channels = (after.match(/\d+/g) ?? []).slice(0, 3).map(Number);
	const sum = channels.reduce((a, b) => a + b, 0);
	expect(sum, `expected a light chrome bg, got ${after}`).toBeGreaterThan(500);
});

test('a colourless widget follows the theme: the analog clock hands track --np-fg', async ({
	page
}) => {
	await gotoStudio(page);
	// A default analog clock sets NO colour, so its hands resolve var(--np-fg) — they must follow a theme.
	await addWidget(page, 'Analog Clock');
	const hand = page.locator('.np-clock-hour').first();
	const handColor = () => hand.evaluate((el) => getComputedStyle(el).backgroundColor);
	const before = await handColor(); // default --np-fg ≈ white

	await openSection(page, 'themes');
	await page.getByRole('button', { name: 'Solarized Light', exact: true }).click();

	// Solarized Light sets --np-fg to a dark ink → the hands repaint dark (proves it tracks the token).
	await expect.poll(handColor).not.toBe(before);
	const after = (await handColor()).match(/\d+/g)?.slice(0, 3).map(Number) ?? [255, 255, 255];
	expect(
		after.reduce((a, b) => a + b, 0),
		`expected dark hands, got ${after}`
	).toBeLessThan(400);
});

test('the studio draws a custom title bar with window controls', async ({ page }) => {
	await gotoStudio(page);
	const bar = page.locator('.st-top');
	await expect(bar).toBeVisible();
	// The bar is the window drag region (borderless window — decorations:false).
	expect(await bar.getAttribute('data-tauri-drag-region')).not.toBeNull();
	for (const name of ['Minimize', 'Maximize or restore', 'Close'])
		await expect(bar.getByRole('button', { name, exact: true })).toBeVisible();
});
