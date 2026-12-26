import os from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// End-to-end layout checks against a bundle of the SPA with the dev Tauri mock (src/lib/devMock.ts)
// installed — a REAL browser (so a real layout engine, unlike happy-dom) drives the studio with a
// stubbed backend. This covers the layout/interaction surface the vitest unit tests structurally can't
// (geometry, flexbox, drag). No Tauri runtime → no live sensors/persistence; those need the native app.
//
// One bundle and server PER RUN, on its own port. With a fixed port + reuseExistingServer, a second concurrent
// `test:e2e` (another terminal, another agent) silently attached to the first run's server — and lost it
// mid-run when the first run finished and shut it down. Pick the port once in the runner; the workers
// inherit it through the environment (they re-evaluate this file). Set E2E_PORT to pin/reuse a server;
// a reused one can also be `vite dev`, which skips the build and picks up edits.
process.env.E2E_PORT ||= String(20000 + Math.floor(Math.random() * 10000));
const PORT = Number(process.env.E2E_PORT);
// The run's own bundle (e2e/vite.e2e.config.ts), deleted by the global teardown.
process.env.E2E_OUT_DIR ||= path.join(os.tmpdir(), `widgetsack-e2e-${PORT}`);

export default defineConfig({
	testDir: './e2e',
	globalTeardown: './e2e/global-teardown.ts',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	// Cap parallelism: spawning one headless Chromium per core at once is flaky on Windows
	// ("browserType.launch: spawn UNKNOWN" under the launch storm). CI runs E2E in its own job on a
	// 4-vCPU Linux runner, leaving one core for the Vite server.
	// Locally 8 finish in two thirds of the time of 4, where the PC has threads to spare.
	workers: process.env.CI ? 3 : Math.min(8, Math.max(2, Math.floor(os.availableParallelism() / 4))),
	reporter: 'list',
	use: {
		baseURL: `http://127.0.0.1:${PORT}`,
		// Recording a trace costs about a third of the suite's CPU time, so only CI's retry of a failed
		// test records one. To debug a local failure, rerun that test with `--trace on`.
		trace: 'on-first-retry',
		screenshot: 'only-on-failure'
	},
	// A realistic desktop studio height: the default Desktop Chrome 720px is shorter than the studio's
	// tall context menus render to on Linux/CI fonts, which pushed bottom items (e.g. "Into 2×2 grid")
	// off-screen and timed the click out. 960px gives menus room; the .ctx max-height is the backstop.
	projects: [
		{
			name: 'chromium',
			use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 960 } }
		}
	],
	webServer: {
		// A development-mode bundle served as static files; e2e/vite.e2e.config.ts says why.
		command:
			'npx vite build --config e2e/vite.e2e.config.ts --logLevel warn && ' +
			`npx vite preview --config e2e/vite.e2e.config.ts --port ${PORT} --strictPort --host 127.0.0.1`,
		env: { NODE_ENV: 'development' },
		url: `http://127.0.0.1:${PORT}`,
		reuseExistingServer: !process.env.CI,
		timeout: 120_000
	}
});
