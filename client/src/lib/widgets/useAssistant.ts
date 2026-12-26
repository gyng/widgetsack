// Per-instance generation for the AI Briefing widget — the stateful half of the AssistantHost
// container (AGENTS.md §6: wiring lives in the widgets layer, not in meters/). It snapshots the live
// sensor hub, calls the LLM provider on the widget's own schedule (interval or cron), and exposes
// the text; the pure meters/Assistant meter just renders what it's given. Pure logic lives
// elsewhere — the schedule math in core/schedule.ts, the prompt in core/llm.ts.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { errorText } from '../core/errorText';
import { useTelemetryHub } from './telemetryContext';
import { useSensors } from './useSensors';
import type { SensorValue, TelemetryHub } from '../core/telemetry';
import { buildAssistantMessages } from '../core/llm';
import { LANGUAGES, language } from '../core/i18n';
import { singleFlight } from '../core/singleFlight';
import { cronMatches, intervalMs, isCron } from '../core/schedule';
import { isStudioWindow } from '../overlay';
import { speakOwned } from './plugins/llm-tts';
import { llmComplete } from './plugins/llm-commands';

// The default sensor snapshot ("auto") — present-only; absent ids are skipped.
const AUTO_WATCH = [
	'cpu.total',
	'mem.used',
	'gpu.util',
	'gpu.temp',
	'net.down',
	'net.up',
	'host.uptime',
	'battery.percent',
	'proc.cpu.top.name',
	'proc.mem.top.name'
];
const MIN_INTERVAL_MS = 15_000; // floor so a misconfigured "1s" can't hammer a paid API
const FIRST_DELAY_MS = 3_000;

function readingOf(v: SensorValue | null): number | string | null {
	if (!v) return null;
	if (v.kind === 'scalar') return Math.round(v.value * 10) / 10;
	if (v.kind === 'text') return v.value;
	return null;
}

/** The sensor ids a snapshot reads: the CSV list, or AUTO_WATCH for blank / "auto". */
function snapshotIds(sensorsCsv: string): string[] {
	const csv = sensorsCsv.trim();
	return csv && csv.toLowerCase() !== 'auto'
		? csv
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean)
		: AUTO_WATCH;
}

function snapshot(hub: TelemetryHub, sensorsCsv: string): Record<string, number | string> {
	const out: Record<string, number | string> = {};
	for (const id of snapshotIds(sensorsCsv)) {
		const r = readingOf(hub.sensor(id).getSnapshot().value);
		if (r !== null) out[id] = r;
	}
	return out;
}

export type AssistantConfig = {
	prompt: string;
	schedule: string;
	sensors: string;
	speak?: boolean;
};
export type AssistantState = {
	text: string;
	busy: boolean;
	error: string;
	refresh: () => Promise<void>;
};

export function useAssistant(cfg: AssistantConfig): AssistantState {
	const hub = useTelemetryHub();
	const [text, setText] = useState('');
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	const mounted = useRef(true);
	// Stops the briefing this widget last spoke (a no-op once another speaker took over).
	const stopSpeech = useRef<(() => void) | null>(null);
	useEffect(
		() => () => {
			mounted.current = false;
			// A removed widget must not keep talking.
			stopSpeech.current?.();
		},
		[]
	);
	// Latest config without retriggering the generator's identity on every keystroke. Committed after
	// render (not during it); `generate` only reads it later, from timers/handlers.
	const cfgRef = useRef(cfg);
	useEffect(() => {
		cfgRef.current = cfg;
	});
	// Hold a live subscription on every id the snapshot reads for the widget's lifetime. Nothing
	// renders these values — the point is DEMAND: the backend only polls demand-gated sensors (gpu.*,
	// proc.*.top, …) while some window subscribes to them, so without this the briefing's snapshot
	// would find them absent on an overlay that shows no other widget bound to them.
	const ids = useMemo(() => snapshotIds(cfg.sensors), [cfg.sensors]);
	useSensors(hub, ids);

	const generateOnce = useCallback(async (): Promise<void> => {
		if (!mounted.current) return;
		setBusy(true);
		setError('');
		try {
			const readings = snapshot(hub, cfgRef.current.sensors);
			const answerIn = language() === 'en' ? undefined : LANGUAGES[language()];
			const asked = buildAssistantMessages(cfgRef.current.prompt, readings, answerIn);
			const out = await llmComplete(asked, {
				temperature: 0.4,
				maxTokens: 200
			});
			const trimmed = out.trim();
			if (!mounted.current) return;
			setText(trimmed);
			if (cfgRef.current.speak) stopSpeech.current = speakOwned(trimmed);
		} catch (e) {
			if (mounted.current) setError(errorText(e));
		} finally {
			if (mounted.current) setBusy(false);
		}
	}, [hub]);
	// Provider calls can outlive the shortest schedule. Collapse ticks/manual refreshes that arrive
	// mid-request into one trailing refresh so calls never overlap or complete out of order.
	const generate = useMemo(() => singleFlight(generateOnce), [generateOnce]);

	useEffect(() => {
		// Auto-generation runs ONLY on the overlay (the always-on surface). The studio shows the last
		// value + a manual refresh, so editing a layout doesn't rack up paid calls.
		if (isStudioWindow()) return;
		const ms = intervalMs(cfg.schedule);
		if (ms === null && !isCron(cfg.schedule)) return;
		let cancelled = false;
		const tick = (): void => {
			/* v8 ignore next -- cleanup clears every timer; this only protects an already-queued callback. */
			if (!cancelled) void generate();
		};
		// Absolute minutes allow a daily/weekly schedule to run again on later days. Cron checks use
		// local wall time and never generate an out-of-schedule startup response.
		let lastFireMinute = -1;
		const scheduledTick = (): void => {
			if (ms !== null) {
				tick();
				return;
			}
			const now = new Date();
			const minute = Math.floor(now.getTime() / 60_000);
			if (cronMatches(cfg.schedule, now) && minute !== lastFireMinute) {
				lastFireMinute = minute;
				tick();
			}
		};
		const initial = setTimeout(scheduledTick, FIRST_DELAY_MS);
		const timer = setInterval(scheduledTick, ms === null ? 30_000 : Math.max(MIN_INTERVAL_MS, ms));
		return () => {
			cancelled = true;
			clearTimeout(initial);
			clearInterval(timer);
		};
	}, [cfg.schedule, generate]);

	const refresh = useCallback(() => generate(), [generate]);
	return { text, busy, error, refresh };
}
