import { createRoot } from 'react-dom/client';
import './styles.css';
import './fonts.css';
import { loadWindow } from './App';
import { followLanguage, startLanguage } from './lib/i18n';
import { isStudioWindow } from './lib/bridge/studioWindow';
import { sendTrayWords } from './lib/trayWords';

// NOTE: deliberately NOT wrapped in <React.StrictMode>. Each window's init runs non-idempotent Tauri
// side-effects (window sizing, overlay reconcile, listen() registration, source startup) and
// StrictMode double-invokes effects in dev, which would double-spawn overlays/listeners. Re-enable
// once every effect is proven cleanup-correct (see the migration notes).
// In dev, when running in a PLAIN browser (no Tauri runtime — e.g. `npm run dev` opened for Playwright
// verification), install the Tauri mock so the studio boots without a backend. No-op inside the real
// WebView (which has __TAURI_INTERNALS__) and stripped from production builds.
async function boot() {
	// First: texts are made when the modules that hold them load. main.test.ts keeps those out of what is
	// imported above.
	await startLanguage().catch(console.warn);
	if (import.meta.env.DEV && !('__TAURI_INTERNALS__' in window)) {
		const { installDevMock } = await import('./lib/devMock');
		installDevMock();
	}
	(await import('./lib/widgets/canvas/install')).noteInstall();
	const root = document.getElementById('root');
	// Not Studio: it may hold unsaved work.
	if (!isStudioWindow()) followLanguage();
	void sendTrayWords().catch(console.warn);
	const App = await loadWindow();
	if (root) createRoot(root).render(<App />);
}
void boot();
