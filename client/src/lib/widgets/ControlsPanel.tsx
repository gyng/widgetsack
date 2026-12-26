// Settings → Shortcuts: lists every registered control (grouped), shows its effective
// binding, lets the user rebind keyboard chords (capture the next chord), flags conflicts, and resets
// one or all remaps. All the logic (formatTriggers, detectConflicts, mergeOverrides) lives in
// core/controls.ts — this is just the presentational shell + the capture interaction. Pointer/wheel
// gestures and the multi-directional nudge are shown read-only; remap those by editing controls.json
// (it live-reloads).
import { t } from '../core/i18n';
import { useEffect, useMemo, useState } from 'react';
import { getEditHotkey } from '../appUpdate';
import { defaultEditHotkey, editHotkeyLabel, type EditHotkeyStatus } from '../core/editHotkey';
import {
	detectConflicts,
	formatTriggers,
	listControls,
	mergeOverrides,
	parseKeyEvent,
	type Control,
	type ControlGroup,
	type ControlOverrides,
	type Trigger
} from '../core/controls';
import { anyAppKeys, keys, onMac } from '../keyNames';
import { Action, Actions, Label } from '../studio/kit';
import { Line, Lines } from './settingsRows';

type Props = {
	overrides: ControlOverrides;
	onRebind: (id: string, trigger: Trigger) => void;
	onReset: (id: string) => void;
	onResetAll: () => void;
};

const GROUP_LABEL: Record<ControlGroup, string> = {
	edit: 'Edit',
	selection: 'Selection',
	view: 'View',
	navigation: 'Navigation',
	file: 'File',
	widget: 'Widgets'
};
const GROUP_ORDER: ControlGroup[] = ['edit', 'selection', 'view', 'file', 'navigation', 'widget'];

// The OS-level hotkeys the backend registers (main.rs / hotkey.rs). They work while any app is focused
// and can't be remapped from here, so they're listed read-only as "built-in" — the rescue chord in
// particular must be discoverable from the same page as every other shortcut. The edit chord is the
// CONFIGURED one (changed in Settings → General), read from the backend.
const EDIT_SHORTCUT = {
	label: 'Edit the desktop',
	help: `Arrange widgets right on the desktop. ${keys('Ctrl+E')} does the same inside a widgetsack window. Change it in General.`
} as const;
export const BUILTIN_SHORTCUTS = [
	{
		label: 'Rescue all windows',
		keys: 'Ctrl+Alt+Shift+E',
		help: 'Forces every widgetsack window interactive and brings it forward — even if its webview crashed.'
	}
] as const;
const MOD_KEYS = ['Control', 'Shift', 'Alt', 'Meta', 'OS'];

// Rebindable in-app only when it's a small set of key chords (≤2). Pointer/wheel and the 8-arrow nudge
// are read-only here (capturing those is fiddly + footgun-prone); edit controls.json to remap them.
function rebindableAsKey(c: Control): boolean {
	return (
		c.triggers.length > 0 && c.triggers.length <= 2 && c.triggers.every((t) => t.type === 'key')
	);
}

function triggerText(triggers: Trigger[]): string {
	return formatTriggers(triggers) || t('None');
}

// The registry's labels double as mid-sentence hints, so some start in lower case.
function rowLabel(label: string): string {
	return label[0].toUpperCase() + label.slice(1);
}

function keyEventToTrigger(e: KeyboardEvent): Trigger {
	const chord = parseKeyEvent(e);
	const next: Trigger = { type: 'key', key: chord.key };
	if (chord.ctrl) next.ctrl = true;
	if (chord.shift) next.shift = true;
	if (chord.alt) next.alt = true;
	if (chord.meta) next.meta = true;
	return next;
}

export default function ControlsPanel({ overrides, onRebind, onReset, onResetAll }: Props) {
	const [capturing, setCapturing] = useState<string | null>(null);
	// The configured global edit hotkey (null until read / outside the app → the default chord).
	const [editHotkey, setEditHotkey] = useState<EditHotkeyStatus | null>(null);
	useEffect(() => {
		let alive = true;
		void getEditHotkey().then((s) => {
			if (alive) setEditHotkey(s);
		});
		return () => {
			alive = false;
		};
	}, []);
	const globalShortcuts = [
		{ ...EDIT_SHORTCUT, keys: editHotkey ? editHotkeyLabel(editHotkey) : defaultEditHotkey(onMac) },
		...BUILTIN_SHORTCUTS
	];
	const all = listControls();
	const conflictIds = useMemo(() => {
		const set = new Set<string>();
		for (const c of detectConflicts(mergeOverrides(listControls(), overrides))) {
			set.add(c.a);
			set.add(c.b);
		}
		return set;
	}, [overrides]);

	// While capturing, the next real key chord becomes the binding; Escape cancels. Capture-phase so it
	// wins over the app's own keyboard dispatch.
	useEffect(() => {
		if (!capturing) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				setCapturing(null);
				return;
			}
			if (MOD_KEYS.includes(e.key)) return; // wait for a non-modifier key
			e.preventDefault();
			e.stopPropagation();
			onRebind(capturing, keyEventToTrigger(e));
			setCapturing(null);
		};
		window.addEventListener('keydown', onKey, true);
		return () => window.removeEventListener('keydown', onKey, true);
	}, [capturing, onRebind]);

	const groups = GROUP_ORDER.filter((g) => all.some((c) => c.group === g));

	return (
		<>
			{groups.map((g) => (
				<div key={g}>
					<Label>{GROUP_LABEL[g]}</Label>
					<Lines>
						{all
							.filter((c) => c.group === g)
							.map((c) => {
								const ov = overrides[c.id];
								const label = rowLabel(c.label);
								const keys = triggerText(ov?.triggers ?? c.triggers);
								return (
									<Line
										key={c.id}
										data-control={c.id}
										name={label}
										title={label}
										actions={
											(rebindableAsKey(c) || ov) && (
												<>
													{rebindableAsKey(c) && (
														<Action
															aria-label={`Change ${label}`}
															onClick={() => setCapturing(c.id)}
														>
															Change
														</Action>
													)}
													{ov && (
														<Action
															aria-label={`Reset ${label}`}
															title="Reset to default"
															onClick={() => onReset(c.id)}
														>
															Reset
														</Action>
													)}
												</>
											)
										}
										meta={
											capturing === c.id ? (
												<span role="status">Press keys, or Esc</span>
											) : conflictIds.has(c.id) ? (
												<span className="st-note" data-tone="error">
													{keys}, used twice
												</span>
											) : (
												keys
											)
										}
									/>
								);
							})}
					</Lines>
				</div>
			))}
			<Label>From any app</Label>
			<Lines>
				{globalShortcuts.map((b) => (
					<Line key={b.label} name={b.label} title={b.help} meta={anyAppKeys(b.keys)} />
				))}
			</Lines>
			<Actions>
				<Action tone="quiet" onClick={onResetAll}>
					Reset all shortcuts
				</Action>
			</Actions>
		</>
	);
}
