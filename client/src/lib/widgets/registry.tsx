// Maps a widget `type` to its React component, and pairs the component layer with the
// framework-agnostic metas in core/widget.ts. `registerWidget` is the plugin entry point
// (Phase 8): register a meta + its component in one call. The built-in metas are
// registered by core/widget on load; this attaches their components.

import type { ComponentType } from 'react';
import { desktopTemplates } from '../core/desktopPack';
import { isMacWebview, MAC_UNSUPPORTED_WIDGETS } from '../core/platform';
import { registerTemplates } from '../core/templates';
import { paletteEntry, type PaletteEntry } from '../core/catalogGroups';
import { getMeta, listMetas, registerMeta, type WidgetMeta } from '../core/widget';
import { asMeter, type MeterComponent, type MeterProps } from './meterProps';
import Gauge from './meters/Gauge';
import AlertsHost from './AlertsHost';
import ChecklistHost from './ChecklistHost';
import ServiceHealthHost from './ServiceHealthHost';
import AudioMixerHost from './AudioMixerHost';
import History from './meters/History';
import CommandHost from './CommandHost';
import CustomHtmlHost from './CustomHtmlHost';
import AiUsageHost from './AiUsageHost';
import Sparkline from './meters/Sparkline';
import Text from './meters/Text';
import Clock from './meters/Clock';
import WorldClock from './meters/WorldClock';
import Calendar from './meters/Calendar';
import Countdown from './meters/Countdown';
import AnalogClock from './meters/AnalogClock';
import Bar from './meters/Bar';
import ButtonHost from './ButtonHost';
import Cpu from './meters/Cpu';
import VectorDisplayHost from './VectorDisplayHost';
import Readings from './meters/Readings';
import SystemMonitor from './meters/SystemMonitor';
import Battery from './meters/Battery';
import GpuPanel from './meters/GpuPanel';
import Bluetooth from './meters/Bluetooth';
import Disks from './meters/Disks';
import TopProcess from './meters/TopProcess';
import ProcessWatch from './meters/ProcessWatch';
import NetConnections from './meters/NetConnections';
import Ping from './meters/Ping';
import Wifi from './meters/Wifi';
import Spectrum from './meters/Spectrum';
import { LevelMeterHost, PitchHost, TempoHost } from './SoundHosts';
import Iframe from './meters/Iframe';
import Zone from './meters/Zone';
import Spacer from './meters/Spacer';
import Timer from './meters/Timer';
import Recyclebin from './meters/Recyclebin';
import StickyNote from './meters/StickyNote';
import AudioSwitcherHost from './AudioSwitcherHost';
import MonitorSwitchHost from './MonitorSwitchHost';
import KeepAwakeHost from './KeepAwakeHost';
import VolumeHost from './VolumeHost';
import ImageHost from './ImageHost';
import LauncherHost from './LauncherHost';
import BrightnessHost from './BrightnessHost';
import LyricsHost from './LyricsHost';
import './meters/Interactive.css';

export type { MeterComponent };
export { asMeter };

const components: Record<string, MeterComponent> = {
	alerts: asMeter(AlertsHost),
	checklist: asMeter(ChecklistHost),
	servicehealth: asMeter(ServiceHealthHost),
	audiomixer: asMeter(AudioMixerHost),
	history: asMeter(History),
	command: asMeter(CommandHost),
	customhtml: asMeter(CustomHtmlHost),
	aiusage: asMeter(AiUsageHost),
	gauge: asMeter(Gauge),
	sparkline: asMeter(Sparkline),
	text: asMeter(Text),
	clock: asMeter(Clock),
	worldclock: asMeter(WorldClock),
	calendar: asMeter(Calendar),
	countdown: asMeter(Countdown),
	analogclock: asMeter(AnalogClock),
	bar: asMeter(Bar),
	button: asMeter(ButtonHost),
	launcher: asMeter(LauncherHost),
	lyrics: asMeter(LyricsHost),
	brightness: asMeter(BrightnessHost),
	cpu: asMeter(Cpu),
	vectordisplay: asMeter(VectorDisplayHost),
	system: asMeter(SystemMonitor),
	readings: asMeter(Readings),
	battery: asMeter(Battery),
	gpu: asMeter(GpuPanel),
	disks: asMeter(Disks),
	bluetooth: asMeter(Bluetooth),
	topproc: asMeter(TopProcess),
	procwatch: asMeter(ProcessWatch),
	netconn: asMeter(NetConnections),
	ping: asMeter(Ping),
	wifi: asMeter(Wifi),
	spectrum: asMeter(Spectrum),
	tempo: asMeter(TempoHost),
	pitch: asMeter(PitchHost),
	levels: asMeter(LevelMeterHost),
	iframe: asMeter(Iframe),
	zone: asMeter(Zone),
	spacer: asMeter(Spacer),
	timer: asMeter(Timer),
	recyclebin: asMeter(Recyclebin),
	audioswitch: asMeter(AudioSwitcherHost),
	monitorswitch: asMeter(MonitorSwitchHost),
	volume: asMeter(VolumeHost),
	keepawake: asMeter(KeepAwakeHost),
	image: asMeter(ImageHost),
	note: asMeter(StickyNote)
};

/** Back-compat alias used by WidgetHost (`registry[instance.type]`). */
export const registry = components;

/** Register a plugin widget: its meta (defaults + config schema) + its component. Generic over the
 * component's (narrower) props so a correctly-typed meter registers without casts. */
export function registerWidget<P extends MeterProps>(
	meta: WidgetMeta,
	component: ComponentType<P>
): void {
	registerMeta(meta);
	components[meta.type] = asMeter(component);
}

/** Palette items (registered metas that have a component), in registration order. `category` is
 * the palette group header (builtins declare one; plugin widgets default to the plugin name).
 * Widgets that can't work on this platform are left out. */
export function paletteItems(mac: boolean = isMacWebview(navigator.userAgent)): PaletteEntry[] {
	return listMetas()
		.filter((m) => components[m.type] && !(mac && MAC_UNSUPPORTED_WIDGETS.has(m.type)))
		.map(paletteEntry);
}

// The Desktop groups, ready to add. Here because this layer knows the platform.
registerTemplates('desktop', desktopTemplates(isMacWebview(navigator.userAgent)), 'Desktop');

export { getMeta };
