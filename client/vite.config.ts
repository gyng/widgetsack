import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { pack } from '../streamdeck/pack.mjs';
import textPlugin from './scripts/textPlugin.mjs';
import app from './package.json' with { type: 'json' };

// Which environment a unit test gets. Building a DOM costs far more than most tests, so only files
// that need one pay for it: every *.test.tsx, plus the *.test.ts below (React hooks, and modules that
// touch window, document or localStorage). A new *.test.ts that fails with "document is not defined"
// belongs in this list.
const DOM_TESTS = [
	'src/**/*.test.tsx',
	'src/**/use*.test.ts',
	'src/stores/*.test.ts',
	'src/lib/studio/properties/remembered.test.ts',
	'src/lib/widgets/shader/*.test.ts',
	'src/lib/{appUpdate,tts}.test.ts',
	'src/lib/overlay.{display,reveal,watch}.test.ts',
	'src/lib/calendar/processor.test.ts',
	'src/lib/ddc/monitorInputSnapshots.test.ts',
	'src/lib/llm/chatSession.test.ts',
	'src/lib/telemetry/source.test.ts',
	'src/lib/widgets/cssEditorExt.test.ts',
	'src/lib/widgets/canvas/{contentOverflow,firstRun,insertTemplate,install,overlayPrefs,previewTemplate,stageHit}.test.ts',
	'src/lib/widgets/canvas/{studioMonitorPref,waitForStudioRender,widgetDesign}.test.ts',
	'src/lib/widgets/plugins/{ha-exposed-store,packages,packages.parse}.test.ts'
];

// Pure domain tests share one context per worker, which more than halves their cost. Only files that
// leave nothing behind may do so: one that registers a widget, template or control changes what a
// later file sees, so those run in the isolated `node` project. Verify a new entry with
// `npx vitest run --project core --maxWorkers=1 --sequence.shuffle.files`.
const REGISTERS =
	'controls|llm|plugin|studioCatalog|studioOutline|templates|widget|widgetPresentation';
const CORE_TESTS = `src/lib/core/!(${REGISTERS}).test.ts`;

export default defineConfig({
	plugins: [
		// Tests read the source's own English.
		!process.env.VITEST && textPlugin(),
		react(),
		{
			// Installed from Settings → Stream Deck (widgetsack/src/streamdeck.rs).
			name: 'stream-deck-plugin',
			apply: 'build',
			generateBundle() {
				this.emitFile({
					type: 'asset',
					fileName: 'widgetsack.streamDeckPlugin',
					source: pack(app.version)
				});
			}
		}
	],
	// Dedicated, fixed dev port so the Tauri studio always loads THIS app. `strictPort` makes
	// a clash fail loudly instead of silently moving to 5174 and letting Tauri (which points
	// at the fixed devUrl) load whatever else holds the default port. Keep in sync with
	// `devUrl` in widgetsack/tauri.conf.json.
	server: {
		port: 1420,
		strictPort: true
	},
	// Tauri embeds `client/build` (frontendDist). Plain Vite defaults to `dist/`, so pin the
	// output back to `build/` or the desktop bundle finds no frontend.
	build: {
		outDir: 'build',
		emptyOutDir: true,
		// QuickJS-WASM and the complete overlay widget registry are intentionally substantial lazy
		// chunks; both remain below this reviewed ceiling (and their gzip sizes are reported by Vite).
		chunkSizeWarningLimit: 700
	},
	// CodeMirror (the studio's CSS editor) throws "Unrecognized extension value … multiple instances
	// of @codemirror/state" if more than one copy of that package loads — its extensions use
	// `instanceof` against the single state package. node_modules already dedupes to one version, but
	// Vite's dev pre-bundler can still split it across optimized chunks, so pin a single instance both
	// ways: dedupe the resolved module, and pre-bundle the whole CodeMirror set together.
	resolve: {
		dedupe: ['@codemirror/state', '@codemirror/view']
	},
	optimizeDeps: {
		include: [
			'@codemirror/state',
			'@codemirror/view',
			'@codemirror/language',
			'@codemirror/commands',
			'@codemirror/autocomplete',
			'@codemirror/lint',
			'@codemirror/lang-css'
		]
	},
	test: {
		globals: true,
		// Every file gets its own globals and modules, but in a VM context inside a reused worker, so
		// happy-dom and Testing Library are loaded once per worker, not once per file. Plain `threads`
		// costs about three times the CPU. `isolate: false` is cheaper still, but one file's widget
		// registrations then show up in another file's assertions, so only the `core` project has it.
		pool: 'vmThreads',
		// Generous because role queries over a large panel take seconds on a busy machine.
		testTimeout: 20_000,
		projects: [
			{
				extends: true,
				test: {
					name: 'node',
					environment: 'node',
					include: ['src/**/*.test.ts'],
					exclude: [...DOM_TESTS, CORE_TESTS]
				}
			},
			{
				extends: true,
				test: {
					name: 'core',
					environment: 'node',
					pool: 'threads',
					isolate: false,
					include: [CORE_TESTS]
				}
			},
			{
				extends: true,
				test: {
					name: 'dom',
					environment: 'happy-dom',
					setupFiles: ['./src/test-setup.ts'],
					include: DOM_TESTS
				}
			}
		],
		coverage: {
			provider: 'v8',
			reporter: ['text', 'json-summary', 'text-summary'],
			include: ['src/**/*.{ts,tsx}'],
			// Principled exclusions: code that unit tests can't cover usefully. Bootstrap + dev-only
			// mocks; the Canvas organism + studio interactions are covered by the Playwright e2e suite
			// (test:e2e), not happy-dom; and the thin Tauri IO adapters (invoke/listen/emit + window
			// manipulation) are integration glue, not unit logic. Everything else is held to 100%.
			exclude: [
				'src/**/*.{test,spec}.{ts,tsx}',
				'src/test-setup.ts',
				'src/lib/widgets/testHub.tsx',
				'src/**/*.d.ts',
				// bootstrap / dev-only
				'src/main.tsx',
				'src/App.tsx',
				'src/lib/devMock.ts',
				// e2e-driven (Playwright)
				'src/lib/widgets/overlay/{Overlay,OverlayEditor}.tsx',
				'src/lib/widgets/overlay/{useOverlayInit,useOverlayWindow}.ts',
				'src/lib/widgets/stage/{Stage.tsx,useStageLayout.ts,useStageLook.ts}',
				'src/lib/studio/{Studio,StudioFrame,StudioPages,StudioScreens,StudioStageLayer,StudioDialogs,LeftColumn}.tsx',
				'src/lib/studio/{useAgentStudio,useCatalogDrop}.ts',
				// What the two editors share, behind the same Playwright coverage boundary.
				'src/lib/widgets/canvas/{ContextMenu,PropertiesPanel,DefBanner,LayoutReadStatus}.tsx',
				'src/lib/widgets/canvas/{useStageEditor,useJustAdded,useCanvasDrag}.ts',
				'src/lib/widgets/canvas/{useLayoutSession,useLayoutDocument,useLayoutDraft}.ts',
				// DOM-measurement glue: reads getBoundingClientRect off every [data-id] + reacts to
				// Resize/MutationObserver (happy-dom returns zero rects). Its pure seam screenRectToLayout
				// is unit-tested in core/measureMath.test.ts; the rest is runtime/e2e only.
				'src/lib/widgets/canvas/useMeasuredRects.ts',
				// Glyph geometry, exercised by the arrangement browser journey.
				'src/lib/widgets/canvas/measureContent.ts',
				// Decodes and draws an image. Its one decision, isGlyph, is in core/menuBar.ts.
				'src/lib/widgets/menuBarImage.ts',
				// canvas-2D / FFT-stream draw glue: the substance is imperative draw() on a 2D context
				// happy-dom doesn't provide (getContext returns null, client sizes are 0). The pure geometry
				// is unit-tested in cpuCoresMath / sparklineMath / spectrumMath.test.ts; acquire/release is
				// in Spectrum.test.ts; Sparkline's mode wiring (line/histogram/fill/axis) is asserted against
				// a stubbed context in Sparkline.test.tsx. Same class as audio/**.
				'src/lib/widgets/meters/CpuCoresCanvas.tsx',
				'src/lib/widgets/meters/Sparkline.tsx',
				'src/lib/widgets/meters/Spectrum.tsx',
				// WebGL2 and page-geometry glue behind the GPU themes: happy-dom has neither. What to draw, how
				// often and how large is unit-tested in core/{traceScene,effect,effectScene,effectGuard,gpuLimits};
				// running and falling back are in e2e/gpuThemes.spec.ts.
				'src/lib/widgets/shader/{TraceLayer,EffectLayer}.tsx',
				'src/lib/widgets/shader/{collect,programs,renderer,effectRenderer,tryEffect,picture,stills,frameLoop}.ts',
				// overlay-runtime + DOM/canvas glue (ResizeObserver / getImageData / listen-emit +
				// window/monitor manipulation): no domain logic, not drivable under happy-dom. Pure seams
				// live elsewhere (palette.ts for the sampler; per-role reveal in useStudioInit is covered).
				'src/lib/widgets/canvas/useStageSize.ts',
				'src/lib/widgets/canvas/useStudioInit.ts',
				'src/lib/widgets/canvas/wallpaperSampler.ts',
				// plugin barrel: imports + calls the 8 registerXPlugin fns in a try/catch table (wiring,
				// not logic — each plugin is registration-tested individually).
				'src/lib/widgets/plugins/index.ts',
				// Tauri IO adapters (invoke/listen/emit + window/monitor manipulation)
				'src/lib/overlay.ts',
				// Capability adapters extracted from overlay.ts (same invoke/window IO boundary).
				'src/lib/bridge/{application,awake,controls,desktopPicture,fonts,foreignWindows,layouts,logging,menubar,sacks,studioWindow,themes,trayItems,wallpapers}.ts',
				'src/lib/diag.ts',
				'src/lib/utils/**',
				'src/lib/audio/**',
				// Worker constructor and fixed message bridge; lifecycle/parser logic is unit-tested and
				// the actual worker is exercised by the calendar browser journey.
				'src/lib/calendar/{worker,workerClient,sourceClient}.ts',
				'src/lib/windows/**',
				'src/lib/ddc/**',
				'src/lib/telemetry/**',
				'src/lib/components/NowPlaying/source.ts',
				'src/lib/components/NowPlaying/np-source.ts',
				'src/lib/widgets/plugins/*-source.ts',
				'src/lib/widgets/plugins/*-commands.ts'
			],
			// The included unit-test scope is held to literal 100% in every metric. Reachable behavior is
			// covered by focused tests; invariant-only arms that a valid model or third-party callback cannot
			// produce carry a local `v8 ignore` with the invariant stated beside it. Pure IO/DOM/canvas
			// adapters remain excluded above and are verified by their integration/e2e seams instead.
			thresholds: { statements: 100, lines: 100, functions: 100, branches: 100 }
		}
	}
});
