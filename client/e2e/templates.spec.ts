import { expect, test } from '@playwright/test';
import { gotoStudio, openSection, previewTemplate, watchConsole } from './helpers';

// Built-in template geometry, asserted as relations between boxes so that it holds under any zoom. The
// previews share one page: a preview replaces the last one.

test('built-in templates keep their rows and columns', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	await test.step('Clock: the dial has a box, and day and month share a row', async () => {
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
		expect(
			(box?.width ?? 0) > 8 && (box?.height ?? 0) > 8,
			'analog dial not collapsed'
		).toBeTruthy();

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
	await test.step('System monitor: values in columns above the cores', async () => {
		await previewTemplate(page, 'System monitor (legacy)');
		// The per-core grid is a single <canvas> (.np-cpu-cores-canvas) that lays columns out internally;
		// the old .np-cpu-cores CSS grid is gone (it leaked WebView2 memory — see CpuCoresCanvas).
		await expect(page.locator('.np-cpu-cores-canvas')).toBeVisible();

		const g = await page.evaluate(() => {
			const cell = (lbl: string) => {
				const span = Array.from(document.querySelectorAll('.np-text .label')).find(
					(s) => s.textContent?.trim() === lbl
				);
				const host = span && (span.closest('[data-type="text"]') || span.closest('.np-text'));
				if (!host) throw new Error(`missing value cell: ${lbl}`);
				const r = host.getBoundingClientRect();
				return { x: r.x, y: r.y };
			};
			const cores = document.querySelector('.np-cpu-cores-canvas');
			if (!cores) throw new Error('missing cores grid');
			return {
				cpu: cell('CPU'),
				ram: cell('RAM'),
				swap: cell('SWAP'),
				gpu: cell('GPU'),
				vram: cell('VRAM'),
				coresY: cores.getBoundingClientRect().y,
				// The grid is canvas-internal now; the effective column count is surfaced as data-cols.
				coreTracks: Number(cores.getAttribute('data-cols')),
				npText: document.querySelectorAll('.np-text').length
			};
		});

		expect(g.npText).toBe(5);
		expect(Math.abs(g.gpu.x - g.cpu.x), 'GPU column aligns under CPU').toBeLessThan(2);
		expect(Math.abs(g.vram.x - g.ram.x), 'VRAM column aligns under RAM').toBeLessThan(2);
		expect(g.gpu.y, 'GPU/VRAM row sits below the CPU/RAM/SWAP row').toBeGreaterThan(g.cpu.y);
		expect(g.coreTracks, 'per-core grid has 8 columns').toBe(8);
		expect(g.coresY, 'cores grid fills below the value rows').toBeGreaterThan(g.gpu.y);
	});
	await test.step('Network: up above down, up rate left of down rate', async () => {
		await previewTemplate(page, 'Network');
		await expect(page.locator('[data-type="sparkline"][data-sensor="net.up"]')).toBeVisible();

		const g = await page.evaluate(() => {
			const box = (sel: string) => {
				const el = document.querySelector(sel);
				if (!el) throw new Error(`missing ${sel}`);
				const r = el.getBoundingClientRect();
				return { x: r.x, y: r.y, w: r.width, h: r.height };
			};
			const rate = (sensor: string) => {
				const host = document.querySelector(`[data-type="text"][data-sensor="${sensor}"]`);
				const v = host?.querySelector('.value');
				if (!host || !v || !v.parentElement) throw new Error(`missing rate cell ${sensor}`);
				return {
					x: host.getBoundingClientRect().x,
					justify: getComputedStyle(v.parentElement).justifyContent,
					tnum: getComputedStyle(v).fontVariantNumeric
				};
			};
			return {
				up: box('[data-type="sparkline"][data-sensor="net.up"]'),
				down: box('[data-type="sparkline"][data-sensor="net.down"]'),
				upRate: rate('net.up'),
				downRate: rate('net.down'),
				sparks: document.querySelectorAll('[data-type="sparkline"]').length
			};
		});

		expect(g.sparks).toBe(2);
		expect(g.up.y, 'up histogram above down').toBeLessThan(g.down.y);
		expect(Math.abs(g.up.h - g.down.h), 'fixed equal-height rows (no vertical shift)').toBeLessThan(
			2
		);
		expect(Math.abs(g.up.w - g.down.w), 'histograms same width (stretch)').toBeLessThan(2);
		expect(g.upRate.x, 'up rate sits left of down rate').toBeLessThan(g.downRate.x);
		// Chromium 161 serializes flex-end as flow-end.
		expect(g.upRate.justify, 'up value right-anchored').toMatch(/^(flex|flow)-end$/);
		expect(g.downRate.justify, 'down value left-anchored').not.toMatch(/^(flex|flow)-end$/);
		expect(g.upRate.tnum, 'tabular digits (no horizontal shift)').toContain('tabular-nums');
	});
	await test.step('Network: wide rates stay inside the stage', async () => {
		await expect(page.locator('.np-text')).toHaveCount(2);
		// The mock has no network samples. Put wide formatted readings into the real rendered meters
		// to check the text itself, rather than only their fixed-size slots.
		await page.locator('.np-text .value').evaluateAll((values) => {
			values[0].textContent = '1023.9 TiB/s';
			values[1].textContent = '1023.9 TiB/s';
		});
		const bounds = await page.evaluate(() => {
			const stage = document.querySelector('.canvas.studio.designing')?.getBoundingClientRect();
			const frame = document.querySelector('.monitor-frame')?.getBoundingClientRect();
			const rates = [...document.querySelectorAll('.np-text')].map((meter) => {
				const range = document.createRange();
				range.selectNodeContents(meter);
				return range.getBoundingClientRect();
			});
			if (!stage || !frame || rates.length !== 2) throw new Error('Network preview is incomplete');
			return {
				stage: { left: stage.left, right: stage.right, top: stage.top, bottom: stage.bottom },
				frame: { left: frame.left, right: frame.right, top: frame.top, bottom: frame.bottom },
				rates: rates.map((r) => ({ left: r.left, right: r.right, bottom: r.bottom }))
			};
		});
		expect(bounds.frame.left).toBeGreaterThanOrEqual(bounds.stage.left + 1);
		expect(bounds.frame.right).toBeLessThanOrEqual(bounds.stage.right - 1);
		expect(bounds.frame.top).toBeGreaterThanOrEqual(bounds.stage.top + 1);
		expect(bounds.frame.bottom).toBeLessThanOrEqual(bounds.stage.bottom - 1);
		for (const rate of bounds.rates) {
			expect(rate.left).toBeGreaterThanOrEqual(bounds.frame.left - 1);
			expect(rate.right).toBeLessThanOrEqual(bounds.frame.right + 1);
			expect(rate.bottom).toBeLessThanOrEqual(bounds.frame.bottom + 1);
		}
	});
	await test.step('dashboard widgets draw', async () => {
		for (const name of [
			'Status / Alerts',
			'Service Health',
			'App Audio / Microphone',
			'Task Checklist',
			'Sensor History'
		]) {
			await previewTemplate(page, name);
			await expect(page.locator('.np-dashboard').first()).toBeVisible();
		}
	});
	await test.step('tools: nothing runs in a preview', async () => {
		await previewTemplate(page, 'AI Chat');
		await expect(page.locator('.np-ai-chat')).toBeVisible();
		await expect(page.locator('.np-ai-chat')).toContainText('Configure it in Settings');
		await previewTemplate(page, 'CLI Command');
		await expect(page.locator('.world .np-command')).toBeVisible();
		await expect(
			page.locator('.world .np-command').getByRole('button', { name: 'Run', exact: true })
		).toBeDisabled();
	});
	expect(log.errors).toEqual([]);
	expect(log.mockWarns).toEqual([]);
});

test('inline templates line up numbers and charts', async ({ page }) => {
	await gotoStudio(page);
	await test.step('Network · Inline', async () => {
		await previewTemplate(page, 'Network · Inline');
		const readings = page.locator('.world .np-text');
		await expect(readings).toHaveCount(2);
		await expect(readings.first().locator('.label')).toHaveText('▼');
		await expect(readings.last().locator('.label')).toHaveText('▲');
		const boxes = [];
		let largestOwnGap = 0;
		for (const reading of await readings.all()) {
			const graph = reading.locator('.text-sparkline');
			await expect(graph).toBeVisible();
			await expect(graph).toHaveCSS('margin-inline-start', '2px');
			await expect(graph).toHaveCSS('flex-grow', '1');
			boxes.push((await reading.boundingBox())!);
			const colour = await reading.evaluate((e) => getComputedStyle(e).color);
			await expect(graph.locator('.np-sparkline')).toHaveCSS('color', colour);
			await expect(graph).toHaveCSS(
				'font-size',
				await reading.locator('.value').evaluate((el) => getComputedStyle(el).fontSize)
			);
			const value = (await reading.locator('.value').boundingBox())!;
			const spark = (await graph.boundingBox())!;
			const arrow = (await reading.locator('.label').boundingBox())!;
			// In layout pixels: the preview is zoomed to fill the canvas, whatever width that has.
			const zoom = await reading.evaluate(
				(el) => el.getBoundingClientRect().width / (el as HTMLElement).offsetWidth
			);
			expect((value.x - arrow.x - arrow.width) / zoom).toBeLessThan(6);
			await expect(reading.locator('.value')).toHaveCSS('text-align', 'left');
			for (const text of ['0K/s', '<1K/s', '1024K/s', '1.0M/s', '24M/s', '1000M/s']) {
				await reading.locator('.value').evaluate((el, value) => {
					el.textContent = value;
				}, text);
				const next = (await graph.boundingBox())!;
				const glyphEnd = await reading.locator('.value').evaluate((el) => {
					const range = document.createRange();
					range.selectNodeContents(el);
					return range.getBoundingClientRect().right;
				});
				largestOwnGap = Math.max(largestOwnGap, next.x - glyphEnd);
				expect(Math.abs(next.x - spark.x)).toBeLessThan(1);
				expect(Math.abs(next.width - spark.width)).toBeLessThan(1);
			}
			const baseline = await reading.locator('.value').evaluate((el) => {
				const marker = document.createElement('span');
				marker.style.cssText = 'display:inline-block;width:0;height:0';
				el.append(marker);
				const y = marker.getBoundingClientRect().bottom;
				marker.remove();
				return y;
			});
			expect(Math.abs(spark.y + spark.height - baseline)).toBeLessThan(1);
			expect(spark.x).toBeGreaterThanOrEqual(value.x + value.width - 1);
			expect(spark.x + spark.width).toBeLessThanOrEqual(boxes.at(-1)!.x + boxes.at(-1)!.width + 1);
			expect(Math.abs(spark.x + spark.width - boxes.at(-1)!.x - boxes.at(-1)!.width)).toBeLessThan(
				1
			);
		}
		expect(Math.abs(boxes[0].y - boxes[1].y)).toBeLessThan(1);
		const scale = boxes[0].width / (await readings.first().evaluate((el) => el.clientWidth));
		const groupGap = boxes[1].x - boxes[0].x - boxes[0].width;
		expect(groupGap / scale).toBeCloseTo(48, 0);
		expect(groupGap).toBeGreaterThan(largestOwnGap);
	});
	await test.step('System monitor · Inline', async () => {
		await previewTemplate(page, 'System monitor · Inline (legacy)');
		const readings = page.locator('.world .np-text');
		await expect(readings).toHaveCount(5);
		await expect(page.locator('.world .text-sparkline')).toHaveCount(5);
		// At 100% the chart must stop at the digit cap, not the taller font em box.
		// A baseline marker and real font metrics keep this independent of installed fonts/zoom.
		for (const size of [16, 20]) {
			for (const reading of await readings.all()) {
				const bounds = await reading.evaluate((row, fontSize) => {
					(row as HTMLElement).style.setProperty('--np-text-body', `${fontSize}px`);
					const value = row.querySelector('.value')!;
					value.textContent = '100';
					const marker = document.createElement('span');
					marker.style.cssText = 'display:inline-block;width:0;height:0';
					value.append(marker);
					const baseline = marker.getBoundingClientRect().bottom;
					marker.remove();
					const canvas = document.createElement('canvas');
					const ctx = canvas.getContext('2d')!;
					const style = getComputedStyle(value);
					ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
					const digits = ctx.measureText('100');
					const graph = row.querySelector('.text-sparkline')!.getBoundingClientRect();
					const scale = row.getBoundingClientRect().width / (row as HTMLElement).offsetWidth;
					return {
						top: graph.top,
						bottom: graph.bottom,
						baseline,
						cap: digits.actualBoundingBoxAscent * scale
					};
				}, size);
				expect(bounds.top).toBeGreaterThanOrEqual(bounds.baseline - bounds.cap - 1);
				expect(Math.abs(bounds.bottom - bounds.baseline)).toBeLessThan(1);
			}
		}
		const offsets = await readings.evaluateAll((rows) =>
			rows.map((row, i) => {
				const value = row.querySelector('.value')!;
				value.textContent = i % 2 ? '100' : '1';
				const cell = row.getBoundingClientRect(),
					number = value.getBoundingClientRect();
				const spark = row.querySelector('.text-sparkline')!.getBoundingClientRect();
				const scale = cell.width / (row as HTMLElement).offsetWidth;
				if (spark.left - number.right < 6 * scale - 1)
					throw Error('Number and sparkline need a visible six-pixel separation');
				if (number.right > spark.left || spark.right > cell.right + 1)
					throw Error('Number and sparkline columns overlap or clip');
				return number.right - cell.left;
			})
		);
		for (const offset of offsets) expect(Math.abs(offset - offsets[0])).toBeLessThan(1);
	});
});
