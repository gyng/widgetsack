import path from 'node:path';
import { mergeConfig } from 'vite';
import base from '../vite.config.ts';

const root = path.resolve(import.meta.dirname, '..');

// The browser tests run against ONE development-mode bundle, built when the run starts and served as
// static files (playwright.config.ts runs `vite build && vite preview` with this config), not against
// the unbundled dev server:
// - a page load is a few dozen requests instead of several hundred, for every test;
// - nothing is transformed on demand, so the first tests don't pay for a cold server;
// - an edit made while the suite runs (an editor save, another agent) can't reach an open page.
// NODE_ENV=development (set by playwright.config.ts) keeps import.meta.env.DEV true, which is what
// installs the dev Tauri mock.
export default mergeConfig(base, {
	build: {
		// Never client/build: that is what the desktop app embeds.
		outDir: process.env.E2E_OUT_DIR ?? path.join(root, 'node_modules/.cache/e2e'),
		minify: false,
		reportCompressedSize: false,
		chunkSizeWarningLimit: 10_000,
		rolldownOptions: {
			input: {
				index: path.join(root, 'index.html'),
				gallery: path.join(root, 'gallery/index.html'),
				iframeDemo: path.join(root, 'gallery/iframe-demo.html')
			},
			output: {
				// Lazy modules keep their source path as their URL, so a test can delay or patch one with
				// page.route('**/BackgroundPanel.tsx*') or '**/src/lib/devMock.ts'.
				chunkFileNames: (chunk: { facadeModuleId?: string | null }) => {
					const file = chunk.facadeModuleId && path.relative(root, chunk.facadeModuleId);
					return file && /^src[\\/].*\.tsx?$/.test(file)
						? file.replaceAll('\\', '/')
						: 'assets/[name]-[hash].js';
				}
			}
		}
	},
	plugins: [
		{
			name: 'e2e-source-named-chunks',
			// Those chunks end in .ts/.tsx but hold JavaScript; browsers refuse a module without a JS type.
			configurePreviewServer(server: import('vite').PreviewServer) {
				server.middlewares.use((req, res, next) => {
					if (/\.tsx?$/.test(req.url?.split('?')[0] ?? ''))
						res.setHeader('Content-Type', 'text/javascript');
					next();
				});
			}
		}
	]
});
