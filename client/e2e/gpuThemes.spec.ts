import { expect, test, type Page } from '@playwright/test';
import { gotoStudio, mcpClient, openSection } from './helpers';

test('GPU themes say what they cost, and Settings limits them', async ({ page }) => {
	await gotoStudio(page);
	await openSection(page, 'themes');
	await expect(page.getByRole('heading', { name: 'GPU', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Overdrive GPU Always moving' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Frosted glass', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Limit them in Settings.' }).click();

	const pick = async (setting: string, before: string, option: string) => {
		const select = page.getByLabel(setting);
		await expect(select).toHaveText(before);
		await select.click();
		await page.getByRole('option', { name: option, exact: true }).click();
	};
	await pick('GPU effects frame rate', '30 fps', '10 fps');
	await pick('GPU effects resolution', '75%', '25%');
	await page.reload();
	await expect(page.locator('.canvas.studio.edit')).toBeVisible();
	await openSection(page, 'settings');
	await expect(page.getByLabel('GPU effects frame rate')).toHaveText('10 fps');
	await expect(page.getByLabel('GPU effects resolution')).toHaveText('25%');
});

/** Themes that stay for the length of the page: the dev mock keeps none. */
async function withThemes(page: Page) {
	// A quarter of the pixels, so a software renderer is not refused for being slow.
	await page.addInitScript(() =>
		localStorage.setItem('widgetsack.overlay.prefs', JSON.stringify({ gpuScale: 0.25 }))
	);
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
	// A software renderer may be told that it is slow, so only the reply's shape is checked.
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
	// Within the time the copy for the picture would stay.
	await expect(page.locator(stage)).toHaveCount(0, { timeout: 1000 });
	await expect(page.locator('.world')).not.toHaveAttribute('data-shader');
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
		await page.getByTitle(theme, { exact: true }).click();
		const world = page.locator('.world');
		await expect(world).toHaveAttribute('data-shader');
		await expect(page.locator('.st-preview[data-shader]')).toBeVisible();
		await page.evaluate(() => {
			for (const canvas of document.querySelectorAll<HTMLCanvasElement>('canvas.shader-layer'))
				canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
		});
		// Both canvases failed at once. That is one incident, so it rests instead of staying off.
		await expect(world).not.toHaveAttribute('data-shader');
		await expect(world).toHaveAttribute('data-shader', { timeout: 10_000 });
		expect(
			await page.evaluate(() => (window as unknown as { alive(): number }).alive())
		).toBeLessThanOrEqual(3);
		expect(
			await page.evaluate(() => localStorage.getItem('widgetsack.effects.off') ?? '')
		).not.toContain('graphics card');
	});
