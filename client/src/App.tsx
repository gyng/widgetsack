import { lazy, Suspense } from 'react';
import { spectrumSource } from './lib/audio/source';
import { isMenuBarWindow } from './lib/bridge/menubar';
import { isStudioWindow } from './lib/bridge/studioWindow';
import { SpectrumContext } from './lib/widgets/spectrumContext';

// Each window is one of three apps and loads only its own: an overlay for every monitor, the one Studio
// window that edits their layouts, and the panel under the macOS menu bar icon.
const Overlay = lazy(() => import('./lib/widgets/overlay/Overlay'));
const Studio = lazy(() => import('./lib/studio/Studio'));
const MenuBarPanel = lazy(() => import('./lib/widgets/MenuBarPanel'));

export default function App() {
	return <Suspense fallback={null}>{thisWindow()}</Suspense>;
}

function thisWindow() {
	if (isMenuBarWindow()) return <MenuBarPanel />;
	const studio = isStudioWindow();
	return (
		// Here and not with the telemetry hub, because a window captures the sound once for every spectrum.
		<SpectrumContext.Provider value={spectrumSource}>
			<div className={studio ? 'app studio' : 'app'}>
				<main>
					<section>{studio ? <Studio /> : <Overlay />}</section>
				</main>
			</div>
		</SpectrumContext.Provider>
	);
}
