import { expect, test } from '@playwright/test';
import { watchConsole } from './helpers';

// The meters on the gallery page, with seeded data. One page load serves every measurement of a view.

test('gallery: calendar and agenda columns align, and a dial timer runs', async ({ page }) => {
	const log = watchConsole(page);
	// The unrelated iframe demo is sandboxed; keep Vite's injected scripts out of it.
	await page.route('**/gallery/iframe-demo.html', (route) =>
		route.fulfill({ contentType: 'text/html', body: '<p>Embedded page</p>' })
	);
	await page.goto('/gallery/');
	await test.step('calendar headers sit above their dates', async () => {
		const calendar = page.locator('[data-shot="widget-calendar"] .calendar');
		await expect(calendar.locator('.cal-today')).toHaveCount(1);
		for (const width of [220, 180]) {
			await calendar.evaluate((node, size) => {
				node.style.width = `${size}px`;
				// Exercise the wider fallback used when Bahnschrift is unavailable.
				node.style.fontFamily = 'Arial, sans-serif';
			}, width);
			const columns = await calendar.evaluate((node) => {
				const centers = (selector: string) =>
					Array.from(node.querySelectorAll(selector), (cell) => {
						const rect = cell.getBoundingClientRect();
						return rect.x + rect.width / 2;
					});
				return { headers: centers('.cal-wd') };
			});
			const firstWeek = calendar.locator('.cal-row:not(.cal-head)').first();
			const cells = await firstWeek.locator('.cal-day').evaluateAll((nodes) =>
				nodes.map((node) => {
					const rect = node.getBoundingClientRect();
					return rect.x + rect.width / 2;
				})
			);
			for (let i = 0; i < 7; i++) expect(cells[i]).toBeCloseTo(columns.headers[i], 1);
			expect(await calendar.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
			const cell = await calendar.locator('.cal-today').boundingBox();
			const marker = await calendar.locator('.cal-today .cal-number').boundingBox();
			expect(marker!.x + marker!.width / 2).toBeCloseTo(cell!.x + cell!.width / 2, 1);
			expect(marker!.y + marker!.height / 2).toBeCloseTo(cell!.y + cell!.height / 2, 1);
		}
		await calendar.locator('.cal-today').evaluate((node) => node.classList.add('cal-weekend'));
		const todayColor = await calendar
			.locator('.cal-today .cal-number')
			.evaluate((node) => getComputedStyle(node).color);
		const weekendColor = await calendar
			.locator('.cal-weekend:not(.cal-out):not(.cal-today) .cal-number')
			.first()
			.evaluate((node) => getComputedStyle(node).color);
		expect(todayColor).not.toBe(weekendColor);
	});
	await test.step('agenda times and names align', async () => {
		for (const shot of ['widget-agenda', 'preset-work', 'preset-home']) {
			const agenda = page.locator(`[data-shot="${shot}"] .agenda`);
			await expect(agenda.getByText('Dentist', { exact: true })).toBeAttached();
			const rows = await agenda.locator('.ag-event').evaluateAll((nodes) =>
				nodes.map((node) => {
					const time = node.querySelector('.ag-when')!.getBoundingClientRect();
					const name = node.querySelector('.ag-summary')!.getBoundingClientRect();
					return { timeY: time.y, nameY: name.y, nameX: name.x };
				})
			);
			for (const row of rows) {
				expect(Math.abs(row.timeY - row.nameY)).toBeLessThan(0.5);
				expect(row.nameX).toBeCloseTo(rows[0].nameX, 1);
			}
			if (shot.startsWith('preset-')) {
				expect(rows).toHaveLength(2);
				expect(
					await agenda
						.locator('.ag-list')
						.evaluate((node) => node.scrollHeight <= node.clientHeight)
				).toBe(true);
			}
		}
	});
	await test.step('a narrow agenda scrolls to later events', async () => {
		const agenda = page.locator('[data-shot="widget-agenda"] .agenda');
		await expect(agenda.locator('.ag-location').first()).toHaveText('Room 2');
		await expect(agenda.locator('.ag-when').filter({ hasText: 'All day' }).first()).toBeVisible();
		await agenda.evaluate((node) => {
			node.style.width = '180px';
			node.style.height = '150px';
		});
		const list = agenda.getByRole('list', { name: 'Upcoming events' });
		expect(await list.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
		expect(await list.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
		// The browser may not treat the list as scrollable in the instant after it shrinks.
		await expect(async () => {
			await list.press('End');
			await expect
				.poll(() => list.evaluate((node) => node.scrollTop), { timeout: 1000 })
				.toBeGreaterThan(0);
		}).toPass();
	});
	await test.step('a dial timer previews, starts on release and counts to zero', async () => {
		const timer = page.locator('[data-shot="widget-timer-dial"]');
		const value = timer.locator('[data-part="value"]');
		const dial = timer.getByRole('slider', { name: 'Timer duration' });
		await dial.scrollIntoViewIfNeeded();
		const box = (await dial.boundingBox())!;
		expect(Math.abs(box.width - box.height)).toBeLessThan(1);
		// Time stands still from here on, except where the test lets it run. The meters tick on whole seconds.
		await page.clock.install();
		await page.clock.pauseAt(Math.ceil(Date.now() / 1000) * 1000 + 60_000);
		// Waits until the page has stopped moving under the pointer.
		await dial.hover({ position: { x: box.width / 2, y: 8 } });
		await page.mouse.down();
		await expect(value).toHaveText('30:00');
		await page.clock.runFor(1000);
		await expect(value).toHaveText('30:00');
		await page.mouse.up();
		await expect(timer.getByRole('button', { name: 'Pause' })).toBeVisible();
		await page.clock.runFor(1000);
		await expect(value).toHaveText('29:59');
		await timer.getByRole('button', { name: 'Pause' }).click();
		await page.clock.runFor(2000);
		await expect(value).toHaveText('29:59');
		await timer.getByRole('button', { name: 'Reset' }).click();
		await expect(value).toHaveText('00:00');
	});
	expect(log.errors).toEqual([]);
});

const captions = [
	'.cal-wd',
	'.gpu-name',
	'.gpu-stat-label',
	'.disk-meta',
	'.tp-label',
	'.pw-status',
	'.nc-title',
	'.nc-summary',
	'.wf-detail',
	'.rb-size',
	'.cd-label',
	'.cd-sub',
	'.timer-label',
	'.dial-hint',
	'.wx-cond',
	'.wx-hilo',
	'.wx-detail',
	'.wx-day-label',
	'.wx-day-hilo',
	'.sm-moon-illum',
	'.aq-title',
	'.aq-detail',
	'.rss-title',
	'.ag-title',
	'.assistant-label',
	'.transcribe-label',
	'.transcribe-source'
];
const bodies = [
	'.cal-day',
	'.gpu-stat-val',
	'.disk-label',
	'.tp-name',
	'.pw-name',
	'.nc-row',
	'.ping-host',
	'.wf-ssid',
	'.rb-count',
	'.note-area',
	'.sm-time',
	'.sm-moon-name',
	'.aq-band',
	'.rss-row',
	'.ag-row',
	'.assistant-text',
	'.transcribe-text'
];

test('gallery: content widgets use readable type at every density', async ({ page }) => {
	await page.goto('/gallery/?content-density');
	await test.step('body, caption and targets', async () => {
		for (const [density, body, caption, target] of [
			['compact', 14, 12, 28],
			['comfortable', 16, 14, 32],
			['large', 20, 18, 44]
		] as const) {
			const section = page.locator(`[data-density="${density}"]`);
			await expect(section.locator('.content-density-meter')).toHaveCount(20);
			// Wait for the seeded subscriptions, then measure every text role in two browser calls.
			await expect(section.locator('.disk-meta').first()).toBeAttached();
			await expect(section.locator('.rss-row').first()).toBeAttached();
			for (const [selectors, size] of [
				[captions, caption],
				[bodies, body]
			] as const) {
				const roles = await section.evaluate(
					(root, selectors) =>
						selectors.map((selector) => ({
							selector,
							fonts: [
								...new Set(
									Array.from(root.querySelectorAll(selector), (el) => getComputedStyle(el).fontSize)
								)
							]
						})),
					selectors
				);
				for (const role of roles)
					expect(role.fonts, `${density} ${role.selector}`).toEqual([`${size}px`]);
			}
			for (const button of await section
				.locator('.timer-btn,.assistant-refresh,.transcribe-mic')
				.all()) {
				const box = (await button.boundingBox())!;
				expect(box.width).toBeGreaterThanOrEqual(target);
				expect(box.height).toBeGreaterThanOrEqual(target);
			}
			for (const frame of await section.locator('.content-density-meter').all()) {
				const overflow = await frame.evaluate((el) => {
					const box = el.getBoundingClientRect();
					return Array.from(
						el.querySelectorAll(
							'button,textarea,.gpu-name,.gpu-util-val,.cal-title,.cal-wd,.cal-number,.wx-main,.wx-hilo,.wx-detail,.wx-forecast,.aq-detail'
						)
					)
						.filter((node) => {
							const r = node.getBoundingClientRect();
							return (
								r.width > 0 &&
								(r.x < box.x - 1 ||
									r.y < box.y - 1 ||
									r.right > box.right + 1 ||
									r.bottom > box.bottom + 1)
							);
						})
						.map((node) => node.className);
				});
				expect(overflow, `${density}/${await frame.getAttribute('data-meter')} clips`).toEqual([]);
			}
		}
	});
	await test.step('lists scroll and local overrides win', async () => {
		const section = page.locator('[data-density="large"]');
		for (const selector of ['.gpu-stats', '.nc-list', '.rss-list', '.ag-list']) {
			const list = section.locator(selector);
			await expect(list).toHaveCSS('overflow-y', 'auto');
			await list.evaluate((el) => {
				el.parentElement!.style.height = '100px';
				el.scrollTop = el.scrollHeight;
			});
			expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
		}
		const overrides = [
			['calendar', '--cal-wd-size', '.cal-wd'],
			['gpu', '--gpu-stat-label-size', '.gpu-stat-label'],
			['weather', '--wx-detail-size', '.wx-detail'],
			['note', '--note-size', '.note-area']
		];
		for (const [meter, variable, selector] of overrides) {
			const frame = section.locator(`[data-meter="${meter}"]`);
			await frame.evaluate(
				(el, variable) => (el as HTMLElement).style.setProperty(variable, '15px'),
				variable
			);
			await expect(frame.locator(selector).first()).toHaveCSS('font-size', '15px');
		}
		const air = section.locator('.airquality');
		await air.evaluate((el) =>
			(el as HTMLElement).style.setProperty('--aq-fair', 'rgb(120, 180, 140)')
		);
		// The band's own colour marks the dot before its name; the text keeps the widget's colour.
		await expect
			.poll(() =>
				air.locator('.aq-band').evaluate((el) => getComputedStyle(el, '::before').backgroundColor)
			)
			.toBe('rgb(120, 180, 140)');
		await air.evaluate((el) =>
			(el as HTMLElement).style.setProperty('--aq-accent', 'rgb(100, 150, 210)')
		);
		await expect(air.locator('.aq-band')).toHaveCSS('color', 'rgb(100, 150, 210)');
		const mic = section.locator('.transcribe-mic');
		await mic.focus();
		await expect(mic).toHaveCSS('outline-style', 'solid');
	});
});

test('gallery: Home Assistant and ticker follow every density inside their boxes', async ({
	page
}) => {
	await page.goto('/gallery/?density');
	await test.step('text and targets', async () => {
		for (const [density, body, caption, target] of [
			['compact', 14, 12, 28],
			['comfortable', 16, 14, 32],
			['large', 20, 18, 44]
		] as const) {
			const section = page.locator(`[data-density="${density}"]`);
			await expect(section.locator('.density-meter')).toHaveCount(17);
			for (const frame of await section.locator('.density-meter').all()) {
				const scene = (await frame.getAttribute('data-meter')) === 'scene';
				const label = frame.locator('[data-part="label"]').first();
				if (await label.count())
					await expect(label).toHaveCSS('font-size', `${scene ? body : caption}px`);
				const outside = await frame.evaluate((el) => {
					const box = el.getBoundingClientRect();
					return Array.from(
						el.querySelectorAll('button,input,select,[data-part="label"],[data-part="value"]')
					)
						.filter((node) => {
							const r = node.getBoundingClientRect();
							return (
								r.width > 0 &&
								(r.x < box.x - 1 ||
									r.y < box.y - 1 ||
									r.right > box.right + 1 ||
									r.bottom > box.bottom + 1)
							);
						})
						.map((node) => `${node.className}: ${node.textContent?.slice(0, 30)}`);
				});
				expect(outside, `${density}/${await frame.getAttribute('data-meter')} overflow`).toEqual(
					[]
				);
			}
			await expect(section.locator('.np-ticker-state')).toHaveCSS('font-size', `${caption}px`);
			await expect(section.locator('.np-ticker-symbol')).toHaveCSS('font-size', `${body}px`);
			await expect(section.locator('.np-ticker-spark canvas')).toBeVisible();
			await expect(section.locator('.ha-tile-notice')).toHaveCSS('font-size', `${caption}px`);
			for (const button of await section
				.locator(
					'.ha-fan-osc,.ha-climate-btn,.ha-cover-btns button,.hi-toggle,.hi-press,.ha-media-tx button'
				)
				.all()) {
				expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(target);
			}
		}
	});
	await test.step('local overrides win', async () => {
		const sensor = page.locator('[data-density="large"] [data-meter="sensor"]');
		await sensor.evaluate((el) =>
			(el as HTMLElement).style.setProperty('--ha-caption-size', '15px')
		);
		await expect(sensor.locator('.label')).toHaveCSS('font-size', '15px');
		const ticker = page.locator('[data-density="large"] [data-meter="ticker"]');
		await ticker.evaluate((el) =>
			(el as HTMLElement).style.setProperty('--ticker-price-size', '30px')
		);
		await expect(ticker.locator('.np-ticker-price')).toHaveCSS('font-size', '30px');
	});
});

test('gallery: preset shots match in size and keep their media readable', async ({ page }) => {
	const log = watchConsole(page);
	await page.goto('/gallery/?presets');
	await test.step('sizes', async () => {
		const shots = page.locator('[data-shot^="preset-"]');
		await expect(shots).toHaveCount(5);
		const sizes = await shots.evaluateAll((nodes) =>
			nodes.map((node) => {
				const { width, height } = node.getBoundingClientRect();
				return { width, height };
			})
		);
		for (const size of sizes) expect(size).toEqual(sizes[0]);
		for (const group of await shots.locator('.preset-frame > div > [data-def^="dashboard-"]').all())
			await expect(group).toHaveCSS('width', '320px');
		await expect(page.locator('[data-shot="preset-minimal"] [data-group=""]')).toHaveCSS(
			'height',
			'320px'
		);
	});
	await test.step('Gaming media', async () => {
		const media = page.locator('[data-shot="preset-gaming"] .np-nowplaying');
		await expect(media.locator('.np-title')).toHaveText('Midnight Drive');
		for (const selector of ['.np-title', '.np-artist']) {
			expect(
				await media.locator(selector).evaluate((node) => node.scrollWidth <= node.clientWidth)
			).toBe(true);
		}
		const cover = await media.locator('.np-thumb-stack').boundingBox();
		expect(cover!.height).toBeGreaterThan(30);
	});
	expect(log.errors).toEqual([]);
});
