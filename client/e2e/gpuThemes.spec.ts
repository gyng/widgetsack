import { expect as base, test, type Page } from '@playwright/test';
import { addWidget, gotoStudio, mcpClient, openPart, openSection, properties } from './helpers';

// Compiling a shader without a graphics card can take many seconds on a busy machine.
const expect = base.configure({ timeout: 30_000 });
test.describe.configure({ timeout: 120_000 });

/** The processor draws the effects here, which must not count as a slow graphics card. */
const drawFast = (page: Page) =>
	page.addInitScript(() => {
		// The processor draws these here, so leave it few pixels.
		Object.defineProperty(window, 'devicePixelRatio', { value: 0.2 });
		// Effects that draw slowly are refused or rest (core/effectGuard.ts), which on a busy machine is
		// any of them. So the page's clock stands still within a task: every frame takes no time, and the
		// pacing between frames stays real.
		const now = performance.now.bind(performance);
		let task: number | null = null;
		performance.now = () => {
			if (task === null) {
				task = now();
				queueMicrotask(() => (task = null));
			}
			return task;
		};
	});

/** Themes that stay for the length of the page: the dev mock keeps none. */
async function withThemes(page: Page) {
	await drawFast(page);
	await gotoStudio(page);
	await page.evaluate(() => {
		const internals = (
			window as unknown as {
				__TAURI_INTERNALS__: {
					invoke(command: string, args?: Record<string, string>): Promise<unknown>;
				};
			}
		).__TAURI_INTERNALS__;
		const invoke = internals.invoke.bind(internals);
		const themes = new Map<string, string>();
		internals.invoke = async (command, args = {}) => {
			if (command === 'list_themes') return [...themes.keys()];
			if (command === 'load_theme') return themes.get(args.name) ?? null;
			if (command === 'save_theme') return void themes.set(args.name, args.contents);
			return invoke(command, args);
		};
	});
}
const stage = '.world .shader-layer';

const world = (page: Page) => page.locator('.world');
const preview = (page: Page) => page.locator('.st-preview');
const arc = (page: Page) => preview(page).locator('.np-gauge .arc[data-part="fill"]').first();

test('an agent writes an effect: errors by line, then drawn, then gone', async ({ page }) => {
	await withThemes(page);
	const request = await mcpClient(page);
	const source = (tint: string) =>
		`vec3 look(vec2 uv, vec2 p, vec3 bg) {\n\tfloat shade = 0.5;\n\treturn bg * ${tint};\n}`;
	const effect = (tint: string) => ({ source: source(tint), still: true });
	const broken = (await request('broken', 'studio_theme', {
		name: 'Shade',
		effect: effect('shadow')
	})) as { error: string };
	expect(broken.error).toMatch(/not saved[^]*line 3: 'shadow' : undeclared identifier/);
	await expect(page.locator(stage)).toHaveCount(0);

	const done = await request('fixed', 'studio_theme', { name: 'Shade', effect: effect('shade') });
	expect(done).toMatchObject({ theme: 'Shade', effectResult: { msPerFrame: expect.any(Number) } });
	await expect(page.locator('.world')).toHaveAttribute('data-shader', 'custom');
	// The picture that is taken for the agent shows it: half-dark over the empty stage.
	await request('look', 'studio_region', {});
	const alpha = await page.locator(`${stage} + .shader-layer`).evaluate((copy) => {
		const { width, height } = copy as HTMLCanvasElement;
		return (copy as HTMLCanvasElement).getContext('2d')!.getImageData(width / 2, height / 2, 1, 1)
			.data[3];
	});
	expect(alpha).toBeGreaterThan(40);
	expect(await request('read', 'studio_theme', {})).toMatchObject({
		effect: { source: source('shade') }
	});

	await request('off', 'studio_theme', { theme: 'nord' });
	await expect(page.locator(stage)).toHaveCount(0);
	await expect(page.locator('.world')).not.toHaveAttribute('data-shader');
});

test('one widget sits on glass, and the theme stays as it is', async ({ page }) => {
	await drawFast(page);
	await gotoStudio(page);
	await addWidget(page, 'Clock');
	await openPart(properties(page), /Appearance/);
	const pick = async (kind: string) => {
		await properties(page).getByRole('combobox', { name: 'Glass' }).click();
		await page.getByRole('option', { name: kind }).click();
	};
	await pick('Clear');
	await expect(page.locator(stage)).toHaveCount(1);
	await expect(world(page)).not.toHaveAttribute('data-shader');
	await pick('Off');
	await expect(page.locator(stage)).toHaveCount(0);
});

test('a person edits an effect in the theme editor', async ({ page }) => {
	await withThemes(page);
	await openSection(page, 'themes');
	await page.getByRole('button', { name: 'New theme' }).click();
	const dialog = page.getByRole('dialog', { name: 'Theme editor' });
	await dialog.getByRole('button', { name: 'Add effect' }).click();
	await expect(dialog.getByRole('status')).toContainText('ms per frame');
	await expect(dialog.getByLabel('theme css')).not.toContainText('@effect');
	const code = dialog.getByLabel('Effect code');
	await code.click();
	await page.keyboard.press('ControlOrMeta+End');
	await page.keyboard.type('\noops');
	await expect(dialog.getByRole('alert')).toContainText('line 8');
	await expect(dialog.getByRole('button', { name: 'Save and apply' })).toBeDisabled();
	await dialog.getByRole('button', { name: 'Revert' }).click();
	await expect(dialog.getByRole('status')).toContainText('ms per frame');
	await dialog.getByRole('button', { name: 'Save and apply' }).click();
	await expect(dialog).toHaveCount(0);
	await openSection(page, 'layouts');
	await expect(page.locator('.world')).toHaveAttribute('data-shader', 'custom');
});

for (const theme of ['Liquid glass', 'Vectorscope GPU'])
	test(`${theme} comes back after the graphics card was lost`, async ({ page }) => {
		// Counts the GPU contexts that are alive: past about 16 the browser takes the oldest away.
		await page.addInitScript(() => {
			const made: WebGL2RenderingContext[] = [];
			const get = HTMLCanvasElement.prototype.getContext;
			HTMLCanvasElement.prototype.getContext = function (
				this: HTMLCanvasElement,
				...args: never[]
			) {
				const context = (get as (...a: never[]) => unknown).apply(this, args);
				if (context instanceof WebGL2RenderingContext && !made.includes(context))
					made.push(context);
				return context;
			} as typeof get;
			Object.assign(window, { alive: () => made.filter((gl) => !gl.isContextLost()).length });
		});
		await withThemes(page);
		await openSection(page, 'themes');
		await page.locator('.st-item-name').getByText(theme, { exact: true }).click();
		await expect(world(page)).toHaveAttribute('data-shader');
		await expect(page.locator('.st-preview[data-shader]')).toBeVisible();
		// It is back after two seconds, so the page itself records that it was off.
		await world(page).evaluate((el) => {
			const states: boolean[] = [];
			new MutationObserver(() => states.push(el.hasAttribute('data-shader'))).observe(el, {
				attributeFilter: ['data-shader']
			});
			Object.assign(window, { states });
			for (const canvas of document.querySelectorAll<HTMLCanvasElement>('canvas.shader-layer'))
				canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
		});
		// Both canvases failed at once. That is one incident, so it rests instead of staying off.
		await expect
			.poll(() => page.evaluate(() => (window as unknown as { states: boolean[] }).states))
			.toEqual([false, true]);
		expect(
			await page.evaluate(() => (window as unknown as { alive(): number }).alive())
		).toBeLessThanOrEqual(3);
		expect(
			await page.evaluate(() => localStorage.getItem('widgetsack.effects.off') ?? '')
		).not.toContain('graphics card');
	});

test('a shader theme draws the widgets when WebGL2 works', async ({ page }) => {
	await drawFast(page);
	await gotoStudio(page);
	const able = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
	test.skip(!able, 'this browser has no WebGL2');
	await openSection(page, 'themes');
	const style = async (option: string) => {
		await page.getByRole('combobox', { name: 'Style', exact: true }).click();
		await page.getByRole('option', { name: option, exact: true }).click();
	};
	await style('Vector (GPU)');
	await expect(preview(page)).toHaveAttribute('data-shader', 'scope');
	await expect(arc(page)).toHaveCSS('opacity', '0');
	await style('Hairline');
	await expect(preview(page)).not.toHaveAttribute('data-shader');
	await expect(arc(page)).toHaveCSS('opacity', '1');
	await style('Overdrive (GPU)');
	await openSection(page, 'layouts');
	await expect(world(page)).toHaveAttribute('data-shader', 'overdrive');
});

test('without WebGL2 a shader theme shows its plain look', async ({ page }) => {
	await page.addInitScript(() => {
		const real = HTMLCanvasElement.prototype.getContext;
		HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: never[]) {
			return (args[0] as string) === 'webgl2'
				? null
				: (real as (...a: never[]) => never).apply(this, args);
		} as typeof real;
	});
	await gotoStudio(page);
	await openSection(page, 'themes');
	await page.getByRole('button', { name: 'Overdrive GPU Always moving' }).click();
	await expect(preview(page).locator('.shader-layer')).toBeAttached();
	await expect(preview(page)).not.toHaveAttribute('data-shader');
	await expect(arc(page)).toHaveCSS('opacity', '1');
});
