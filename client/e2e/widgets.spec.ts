import { expect, test, type Page } from '@playwright/test';
import {
	addWidget,
	gotoStudio,
	navItem,
	openPart,
	openSection,
	previewTemplate,
	properties,
	studioPage,
	watchConsole
} from './helpers';

const sensorField = (page: Page) => page.getByRole('combobox', { name: 'sensor' });

test('widgets take their settings from the properties', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	await test.step('Text: a sparkline is switched on, resized and hidden', async () => {
		const widget = await addWidget(page, 'Text');
		const graph = widget.locator('.text-sparkline');
		await expect(graph).toHaveCount(0);
		await openPart(properties(page), 'Appearance');
		await page.getByLabel('show sparkline', { exact: true }).check();
		await expect(graph).toBeVisible();
		await page.getByLabel('sparkline width', { exact: true }).fill('24');
		await expect(graph).toHaveCSS('width', '24px');
		await page.getByLabel('show sparkline', { exact: true }).uncheck();
		await expect(graph).toHaveCount(0);
		await expect(widget.locator('.value')).not.toBeEmpty();
	});
	await test.step('Analog Clock: the line thickness leaves the box alone', async () => {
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
	await test.step('Timer: designing cannot start it', async () => {
		const timer = await addWidget(page, 'Timer');
		await expect(timer.getByRole('button', { name: 'Start', exact: true })).toBeDisabled();
		await expect(timer.getByRole('button', { name: 'Reset', exact: true })).toBeDisabled();
		await openPart(properties(page), 'Appearance');
		await page.getByRole('combobox', { name: 'style', exact: true }).click();
		await page.locator('.np-select-option', { hasText: /^dial$/i }).click();
		await expect(timer.locator('.timer-dial')).toBeVisible();
		await expect(timer.getByRole('slider')).toHaveAttribute('aria-disabled', 'true');
	});
	await test.step('App Audio: controls align beside long names', async () => {
		await page.evaluate(() => {
			const internals = (
				window as unknown as {
					__TAURI_INTERNALS__: {
						invoke(command: string, args?: Record<string, unknown>): Promise<unknown>;
					};
				}
			).__TAURI_INTERNALS__;
			const original = internals.invoke.bind(internals);
			internals.invoke = (command, args) =>
				command === 'get_audio_mixer'
					? Promise.resolve({
							sessions: [
								{ id: 'one', name: 'Music', level: 0.5, muted: false },
								{
									id: 'two',
									name: 'An application with a very long display name',
									level: 1,
									muted: true
								}
							],
							microphone: { level: 1, muted: false }
						})
					: original(command, args);
		});
		await previewTemplate(page, 'App Audio / Microphone');
		const mixer = page.getByRole('region', { name: 'App audio mixer' }).first();
		await expect(mixer.locator('.mixer-session')).toHaveCount(2);
		for (const width of [340, 220]) {
			await mixer.evaluate((node, size) => {
				node.style.width = `${size}px`;
			}, width);
			const positions = await mixer.locator('.mixer-controls').evaluateAll((nodes) =>
				nodes.map((node) => {
					return Array.from(node.children, (child) => {
						const rect = child.getBoundingClientRect();
						return { left: rect.left, width: rect.width };
					});
				})
			);
			expect(positions[0]).toEqual(positions[1]);
			expect(await mixer.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
			const mic = await mixer.locator('.mixer-microphone button').boundingBox();
			const app = await mixer.locator('.mixer-controls button').first().boundingBox();
			expect(mic!.x).toBe(app!.x);
		}
	});
	expect(log.errors).toEqual([]);
	expect(log.mockWarns).toEqual([]);
});

test('a sensor is found by typing, picked by pointer or keyboard, or free text', async ({
	page
}) => {
	await gotoStudio(page);
	const gauge = await addWidget(page, 'Gauge');
	const sensor = sensorField(page);
	const options = page.locator('.np-select-menu .np-select-option');
	await sensor.fill('battery');
	await expect
		.poll(async () => {
			const texts = await options.allTextContents();
			return texts.length > 0 && texts.every((text) => /battery/i.test(text));
		})
		.toBe(true);
	await options.first().click();
	await expect(gauge).toHaveAttribute('data-sensor', /^battery\./);

	await sensor.fill('swap');
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	await expect(gauge).toHaveAttribute('data-sensor', /swap/);

	// Typing alone holds the text: one change per id, not per keystroke.
	await sensor.fill('my.custom.metric');
	await expect(gauge).not.toHaveAttribute('data-sensor', 'my.custom.metric');
	await sensor.press('Enter');
	await expect(gauge).toHaveAttribute('data-sensor', 'my.custom.metric');

	// A small closed list.
	const bar = await addWidget(page, 'Bar');
	await openPart(properties(page), 'Appearance');
	const orientation = page.getByRole('combobox', { name: 'orientation' });
	const target = /vertical/i.test((await orientation.textContent())!) ? 'horizontal' : 'vertical';
	await orientation.click();
	await page.locator('.np-select-option', { hasText: target }).click();
	await expect(bar.locator('.np-bar')).toHaveClass(new RegExp(target));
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
