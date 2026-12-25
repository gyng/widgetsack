import snapshot from './localDesktop.sack.json';
import type { WidgetDef, MonitorLayout } from './layoutTree';

export const LOCAL_DESKTOP_DEF = snapshot.library.defs[0] as WidgetDef;
export const LOCAL_DESKTOP_PRESET_NAME = 'Built-in: Local desktop (legacy)';
export function localDesktopMonitor(): MonitorLayout {
	return { root: structuredClone(LOCAL_DESKTOP_DEF.child) as MonitorLayout['root'], floating: [] };
}
