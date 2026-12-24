// The panel under the macOS menu bar icon: a column of ordinary widgets. Much smaller than Canvas on
// purpose: nothing here is edited, placed or persisted. The window is hidden rather than closed, so the
// widgets are only mounted while it shows; that is what releases their sensors in between.
import { useEffect, useState } from 'react';
import { createTelemetryHub } from '../core/telemetry';
import { startAllSources } from '../core/plugin';
import { disposalScope } from '../core/disposalScope';
import '../telemetry/source'; // side-effect: registers the built-in `system` source
import { onAppQuitting } from '../bridge/appQuit';
import { loadMenuBarConfig, openStudioFromMenuBar } from '../bridge/menubar';
import { panelConfig, type MenuBarWidget } from '../core/menuBar';
import { registerBuiltinPlugins } from './plugins';
import { TelemetryHubContext } from './telemetryContext';
import WidgetHost from './WidgetHost';
import './MenuBarPanel.css';

registerBuiltinPlugins();

const isVisible = () => document.visibilityState === 'visible';

export default function MenuBarPanel() {
	const [hub] = useState(createTelemetryHub);
	const [visible, setVisible] = useState(isVisible);
	const [widgets, setWidgets] = useState<MenuBarWidget[]>([]);

	useEffect(() => {
		const scope = disposalScope((err) => console.warn('menu bar cleanup failed', err));
		const start = async () => {
			scope.add(await startAllSources(hub));
			scope.add(await onAppQuitting(async () => undefined)); // nothing to save; don't delay Quit
		};
		start().catch((err) => console.warn('menu bar sources failed', err));
		const onChange = () => setVisible(isVisible());
		document.addEventListener('visibilitychange', onChange);
		scope.add(() => document.removeEventListener('visibilitychange', onChange));
		return () => scope.dispose();
	}, [hub]);

	// Re-read on every opening, so an edited menubar.json applies without a restart.
	useEffect(() => {
		if (!visible) return;
		let current = true;
		loadMenuBarConfig().then(
			(config) => current && setWidgets(config.widgets),
			(err) => console.warn('menubar_config failed', err)
		);
		return () => {
			current = false;
		};
	}, [visible]);

	return (
		<TelemetryHubContext.Provider value={hub}>
			<div className="menubar-panel">
				{visible &&
					widgets.map((widget, i) => (
						<div key={`${i}-${widget.type}`} className="mb-slot" style={{ height: widget.height }}>
							<WidgetHost
								flow
								hub={hub}
								instance={{
									id: `menubar-${i}`,
									type: widget.type,
									rect: { x: 0, y: 0, w: 296, h: widget.height },
									config: panelConfig(widget),
									sensor: widget.sensor
								}}
							/>
						</div>
					))}
				<button type="button" className="mb-studio" onClick={() => void openStudioFromMenuBar()}>
					Open studio
				</button>
			</div>
		</TelemetryHubContext.Provider>
	);
}
