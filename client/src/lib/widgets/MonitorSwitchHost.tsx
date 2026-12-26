// Container (AGENTS.md §6) for the Monitor Switch widget: owns the Tauri wiring (list monitors, read
// current/supported DDC input + display mode, switch via VCP 0x60) and feeds the presentational
// MonitorSwitch meter plain props. A bespoke host — like AudioSwitcherHost — because it sources from
// commands, not a sensor. Registered as the `monitorswitch` component in registry.tsx. The pure
// shaping (which rows, names, stats) lives in core/monitorInputs.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MonitorSwitch from './meters/MonitorSwitch';
import { readMonitorInputSnapshot, saveMonitorInputSnapshot } from '../ddc/monitorInputSnapshots';
import {
	listMonitorInputs,
	setMonitorInput,
	setMonitorVolume,
	type MonitorInputs
} from '../ddc/monitors';
import { setAudioVolume } from '../audio/volume';
import { useSharedSensor } from './useSharedSensor';
import {
	formatStats,
	monitorInputRows,
	parseVolumeTarget,
	volumeAction
} from '../core/monitorInputs';

// Config fields, spread onto the host as props by WidgetHost (see widget.ts `monitorswitch` meta).
type Props = {
	monitor?: string; // GDI device name (\\.\DISPLAYn); blank = the primary monitor
	sources?: string; // optional `code=label[@volume]` spec choosing/ordering/renaming inputs
	volumeTarget?: string; // 'off' (default) | 'system' | 'monitor' — what a paired @volume changes
	volumeDevice?: string; // system target: MMDevice id of the output to set ('' = the default output)
	label?: string; // widget title override
	showCurrent?: boolean;
	showStats?: boolean;
	compact?: boolean; // compact list instead of large touch buttons
	color?: string;
	sensorName?: string; // shares the current input's name as a sensor
};

// DDC reads are slow and the active input rarely changes from outside the app, so poll on a relaxed
// cadence (+ on window focus), like the Audio Switcher — enough to keep the highlight honest.
const REFRESH_MS = 8000;

export default function MonitorSwitchHost({
	monitor,
	sources,
	volumeTarget,
	volumeDevice,
	label,
	showCurrent = true,
	showStats = false,
	compact = false,
	color,
	sensorName
}: Props) {
	const target = monitor?.trim() ?? '';
	const cached = useMemo(() => readMonitorInputSnapshot(target), [target]);
	const [snapshot, setSnapshot] = useState<{
		target: string;
		selected: MonitorInputs | null;
		missing: boolean;
	} | null>(null);
	const [refreshingTarget, setRefreshingTarget] = useState<string | null>(null);
	const [busyValue, setBusyValue] = useState<number | null>(null);
	const refreshId = useRef(0);
	const mounted = useRef(true);
	const busy = useRef(false);
	const targetRef = useRef(target);
	targetRef.current = target;
	const currentSnapshot = snapshot?.target === target ? snapshot : null;
	const selected = currentSnapshot ? currentSnapshot.selected : cached;
	const missing = currentSnapshot?.missing ?? false;
	const loading = currentSnapshot === null;
	const refreshing = refreshingTarget === target;

	// DDC reads in flight. A monitor mid input-switch answers slowly (or not at all until the switch
	// settles), so the interval tick stands down while one is pending instead of stacking blocking
	// reads behind it; focus + post-switch reconciles still go through (they carry fresh intent).
	const inFlight = useRef(0);

	// A routine look is `quiet`: a spinner every few seconds is a distraction, and the frames it draws
	// cost more than all the rest of a calm overlay.
	const refresh = useCallback(
		async (quiet = false): Promise<void> => {
			const request = ++refreshId.current;
			if (!quiet) setRefreshingTarget(target);
			inFlight.current += 1;
			let list: MonitorInputs[];
			try {
				list = await listMonitorInputs(target || undefined);
			} finally {
				inFlight.current -= 1;
			}
			// A configured target is a stable identity key (new picker) or a GDI name (older configs).
			const found = target
				? (list.find((m) => m.gdi === target || (m.stable !== '' && m.stable === target)) ?? null)
				: (list.find((m) => m.primary) ?? list[0] ?? null);
			if (!mounted.current || request !== refreshId.current || targetRef.current !== target) return;
			if (found) saveMonitorInputSnapshot(target, found);
			setSnapshot({ target, selected: found, missing: Boolean(target) && found === null });
			setRefreshingTarget(null);
		},
		[target]
	);

	useEffect(() => {
		mounted.current = true;
		// A changed target must be validated again, even when returning to a previous target.
		setSnapshot(null);
		let alive = true;
		const onFocus = (): void => void refresh();
		onFocus(); // initial load; cached controls stay disabled until this refresh finishes
		window.addEventListener('focus', onFocus);
		const timer = window.setInterval(() => {
			if (alive && inFlight.current === 0 && !busy.current) void refresh(true);
		}, REFRESH_MS);
		return () => {
			alive = false;
			mounted.current = false;
			refreshId.current += 1;
			window.removeEventListener('focus', onFocus);
			window.clearInterval(timer);
		};
	}, [refresh]);

	const pick = useCallback(
		async (value: number): Promise<void> => {
			const gdi = selected?.gdi;
			/* v8 ignore next -- missing/busy selections disable or omit every source row. */
			if (busy.current || !gdi) return;
			busy.current = true;
			refreshId.current += 1;
			setBusyValue(value);
			// A source row can only fire for the selected monitor in the current snapshot.
			setSnapshot((current) => ({
				...current!,
				selected: { ...current!.selected!, current_input: value }
			})); // optimistic highlight
			try {
				// A source's paired volume (`0x12=NS2@35`) applies only when the widget's `volumeTarget`
				// is on (off by default). 'monitor' (the monitor's own speakers, DDC/CI) goes out BEFORE
				// the switch — after it the monitor may stop answering this PC's cable; 'system' (the
				// Windows master volume) follows a successful switch — e.g. turn the PC down when the
				// screen goes to a console. Both best-effort: a failed volume change is logged only.
				const action = volumeAction(
					parseVolumeTarget(volumeTarget),
					rowsRef.current.find((r) => r.value === value)?.volume
				);
				if (action?.target === 'monitor' && !(await setMonitorVolume(gdi, action.volume))) {
					console.warn('monitor volume change failed; switching input anyway');
				}
				const ok = await setMonitorInput(gdi, value);
				if (
					ok &&
					action?.target === 'system' &&
					!(await setAudioVolume(action.volume / 100, volumeDevice?.trim() || undefined))
				) {
					console.warn('system volume change after input switch failed');
				}
				if (mounted.current && targetRef.current === target) {
					await refresh(); // reconcile with what the monitor actually reports (snaps back on failure)
				}
				if (!ok) console.warn('monitor input switch failed; reverted to the reported input');
			} finally {
				busy.current = false;
				if (mounted.current) setBusyValue(null);
			}
		},
		[selected, target, refresh, volumeTarget, volumeDevice]
	);

	const current = showCurrent ? (selected?.current_input ?? null) : null;
	const rows = useMemo(
		() =>
			selected ? monitorInputRows({ discovered: selected.supported, spec: sources, current }) : [],
		[selected, sources, current]
	);
	const input = selected?.current_input ?? null;
	const inputRow = monitorInputRows({ discovered: [], spec: sources, current: input }).find(
		(row) => row.active
	);
	useSharedSensor(sensorName, { '': inputRow?.label ?? '' });
	// The pick callback reads the rows through a ref so a paired volume is looked up at click time
	// without making `pick` depend on (and re-create for) every rows change.
	const rowsRef = useRef(rows);
	rowsRef.current = rows;
	const title = label?.trim() || selected?.friendly || 'Monitor';
	const stats = selected
		? formatStats({
				width: selected.width,
				height: selected.height,
				refreshHz: selected.refresh_hz
			})
		: '';

	return (
		<MonitorSwitch
			title={title}
			rows={rows}
			stats={stats}
			showStats={showStats}
			busyValue={busyValue}
			missing={missing}
			loading={loading}
			refreshing={refreshing}
			unavailable={!loading && !missing && selected === null}
			compact={compact}
			onPick={pick}
			color={color}
		/>
	);
}
