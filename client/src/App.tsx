import type { ComponentType } from 'react';
import { spectrumSource } from './lib/audio/source';
import { isMenuBarWindow } from './lib/bridge/menubar';
import { isStudioWindow } from './lib/bridge/studioWindow';
import { SpectrumContext } from './lib/widgets/spectrumContext';

// Each window is one of three apps and loads only its own: an overlay for every monitor, the one Studio
// window that edits their layouts, and the panel under the macOS menu bar icon.
// Loaded before the first render, not with `lazy`: once React has shown a fallback, it holds the
// content back for 300 ms, and that was a third of an overlay's start.
export async function loadWindow(): Promise<ComponentType> {
	const studio = isStudioWindow();
	const menuBar = isMenuBarWindow();
	// Task Manager names the process of a window after its page.
	document.title = `widgetsack ${studio ? 'studio' : menuBar ? 'menu bar' : 'overlay'}`;
	if (menuBar) return (await import('./lib/widgets/MenuBarPanel')).default;
	const Content = studio
		? (await import('./lib/studio/Studio')).default
		: (await import('./lib/widgets/overlay/Overlay')).default;
	return () => (
		// Here and not with the telemetry hub, because a window captures the sound once for every spectrum.
		<SpectrumContext.Provider value={spectrumSource}>
			<div className={studio ? 'app studio' : 'app'}>
				<main>
					<section>
						<Content />
					</section>
				</main>
			</div>
		</SpectrumContext.Provider>
	);
}
