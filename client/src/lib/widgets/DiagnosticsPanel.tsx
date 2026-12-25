// Studio Diagnostics panel (settings → Diagnostics): polls every window over the diag bridge and shows
// each one's JS heap, retained now-playing sessions + album-art bytes, sensor counts, and DOM size —
// so a memory leak shows up as a climbing heap (and a climbing "art" total is the media-store
// fingerprint). The window LIST comes from the backend (list_window_labels), not the JS reports, so a
// window whose webview crashed — and therefore stopped reporting — still appears (marked "not
// responding") instead of vanishing. Its recovery controls (open devtools, drop click-through) go
// through the backend too, so they work even when that window's own JS is dead. All cross-window
// plumbing lives in lib/diag.ts; the folds/shapes in core/diagnostics.ts. The Logs pane below
// streams the backend's structured log (lib/logs.ts) and "Copy diagnostics" composes a text report
// (core/diagnosticsReport.ts) for a bug report — version, monitors, host process, and the
// watchdog / display-watch / overlay-refit trail plus recent warnings.
import { useEffect, useState } from 'react';
import {
	LOG_CHIPS,
	composeDiagnosticsReport,
	filterLogs,
	formatLogLine,
	matchesChip,
	type ReportMonitor
} from '../core/diagnosticsReport';
import { LOG_LEVELS, mergeLogBacklog, type LogLevel, type LogRecord } from '../core/logs';
import { getLogFilePath, getLogs, revealLogDir, subscribeLogs } from '../logs';
import { copyToClipboard, studioMonitorOptions } from '../overlay';
import { heapUsedFraction } from '../core/diagnostics';
import { formatBytes } from '../core/format';
import { getMeta } from '../core/widget';
import { formatDuration } from '../core/timer';
import { openDevtoolsFor, reloadWindow, setWindowInteractive } from '../diag';
import { useDiagnostics } from './useDiagnostics';
import Select from './Select';
import { Busy, Action, Actions, Field, Input, Label, Note, Switch } from '../studio/kit';
import { Fact, Line, Lines } from './settingsRows';

// Log lines kept client-side (matches the backend ring buffer) and shown in the pane at once.
const LOG_KEEP = 1000;
const LOG_SHOW = 200;

type Props = { appVersion?: string | null };

export default function DiagnosticsPanel({ appVersion = null }: Props) {
	const { rows, proc, timings, costs, resetCosts } = useDiagnostics();
	// Local mirror of the click-through toggle we last sent each overlay (the overlay owns the truth;
	// this just reflects the control state).
	const [interactive, setInteractive] = useState<Record<string, boolean>>({});
	// Backend structured log: the backlog on mount, then the live stream (capped like the backend).
	const [logs, setLogs] = useState<LogRecord[]>([]);
	const [minLevel, setMinLevel] = useState<LogLevel>('warn');
	const [targetText, setTargetText] = useState('');
	const [chip, setChip] = useState<string | null>(null);
	const [logPath, setLogPath] = useState<string | null>(null);
	const [copyStatus, setCopyStatus] = useState<string | null>(null);

	useEffect(() => {
		let alive = true;
		// Until the backlog lands, state holds only live records. Most are also in the backlog (the
		// backend buffers before it emits), but one buffered after the snapshot and streamed before the
		// reply exists only here — merge (deduped) rather than replace.
		void getLogs().then((backlog) => {
			if (alive) setLogs((live) => mergeLogBacklog(backlog, live).slice(-LOG_KEEP));
		});
		const off = subscribeLogs((r) => {
			if (alive) setLogs((prev) => [...prev, r].slice(-LOG_KEEP));
		});
		void getLogFilePath().then((p) => {
			if (alive) setLogPath(p);
		});
		return () => {
			alive = false;
			void off.then((un) => un());
		};
	}, []);

	const toggleInteractive = (label: string, value: boolean): void => {
		setInteractive((m) => ({ ...m, [label]: value }));
		void setWindowInteractive(label, value);
	};

	// A chip narrows to its target (+ component) at the chosen level; otherwise the free-text filter.
	const activeChip = LOG_CHIPS.find((c) => c.id === chip);
	const visibleLogs = (
		activeChip
			? filterLogs(logs, { minLevel, target: '' }).filter((r) => matchesChip(r, activeChip))
			: filterLogs(logs, { minLevel, target: targetText })
	).slice(-LOG_SHOW);

	const copyReport = async (): Promise<void> => {
		let monitors: ReportMonitor[] = [];
		try {
			monitors = await studioMonitorOptions();
		} catch {
			/* no monitor bridge (tests / browser) — the report says so */
		}
		const text = composeDiagnosticsReport({
			appVersion,
			now: Date.now(),
			monitors,
			process: proc,
			logs,
			logFilePath: logPath
		});
		const ok = await copyToClipboard(text);
		setCopyStatus(ok ? 'Diagnostics copied.' : 'Could not copy the diagnostics.');
	};

	return (
		<>
			<Actions>
				<Action
					onClick={() => void copyReport()}
					title="A text report for a bug report: version, monitors, process, and recent warnings"
				>
					Copy diagnostics
				</Action>
				<Action tone="quiet" onClick={() => void revealLogDir()} title={logPath ?? undefined}>
					Open log folder
				</Action>
			</Actions>
			<div aria-live="polite">{copyStatus && <Note>{copyStatus}</Note>}</div>

			<Label>Windows</Label>
			{proc && (
				<Fact label="Widgetsack" help={`pid ${proc.pid}, up ${formatDuration(proc.uptimeSecs)}`}>
					<span title={`Virtual memory ${formatBytes(proc.virtualBytes)}, ${proc.cpus} CPUs`}>
						{proc.cpuPercent.toFixed(1)}% CPU, {formatBytes(proc.memBytes)}
					</span>
				</Fact>
			)}
			{rows.length === 0 ? (
				<Busy>Checking windows…</Busy>
			) : (
				rows.map((row) => {
					const r = row.report;
					const frac = r ? heapUsedFraction(r.heap) : null;
					const used = r?.heap
						? `${formatBytes(r.heap.usedBytes)} of ${formatBytes(r.heap.limitBytes)}`
						: 'Memory unknown';
					return (
						<div key={row.label} role="group" aria-label={`Window ${row.label}`}>
							<Fact
								label={
									<>
										{row.label}
										{r?.monitor != null && <span className="st-mute"> monitor {r.monitor}</span>}
									</>
								}
								help={
									r && (
										<>
											{r.domNodes} elements, {r.activeSensors} of {r.sensors} sensors active,{' '}
											{r.sessions} media sessions, {formatBytes(r.artBytes)} of covers
											{r.widgets.length > 0 && (
												<>
													<br />
													Elements by widget:{' '}
													{r.widgets
														.slice(0, 6)
														.map((w) => `${w.type}${w.count > 1 ? ` ×${w.count}` : ''} ${w.nodes}`)
														.join(', ')}
												</>
											)}
										</>
									)
								}
							>
								{row.responding ? (
									r && `${used}${frac != null ? ` (${Math.round(frac * 100)}%)` : ''}`
								) : (
									<span
										className="st-note"
										data-tone="error"
										title="No reply to the last checks. The window is closed, starting, or has crashed."
									>
										Not responding
									</span>
								)}
							</Fact>
							{row.role !== 'studio' && (
								<>
									<Field label="Clickable">
										<Switch
											aria-label={`Make ${row.label} clickable`}
											title="Turns off click-through, so you can reach the window. Works on a crashed window too."
											checked={!!interactive[row.label]}
											onChange={(e) => toggleInteractive(row.label, e.currentTarget.checked)}
										/>
									</Field>
									<div className="st-with-action">
										<Action
											tone="quiet"
											aria-label={`Reload ${row.label}`}
											title="Restarts this window's page without restarting the app"
											onClick={() => void reloadWindow(row.label)}
										>
											Reload
										</Action>
										<Action
											tone="quiet"
											aria-label={`Open developer tools for ${row.label}`}
											onClick={() => void openDevtoolsFor(row.label)}
										>
											Developer tools
										</Action>
									</div>
								</>
							)}
						</div>
					);
				})
			)}

			{timings.length > 0 && (
				<>
					<Label>CPU time by task</Label>
					<Lines>
						{timings.slice(0, 10).map((t) => (
							<Line
								key={t.key}
								name={t.key}
								title={`${t.samples} runs, ${t.avgMs.toFixed(2)} ms each, ${t.perSec.toFixed(1)} per second`}
								meta={`${t.msPerSec.toFixed(1)} ms/s`}
								data-hot={t.msPerSec >= 5 || undefined}
							/>
						))}
					</Lines>
				</>
			)}

			<Label>Widget updates in Studio</Label>
			{costs.length === 0 ? (
				<Note>None measured yet.</Note>
			) : (
				<>
					<Lines>
						{costs.slice(0, 8).map((c) => (
							<Line
								key={c.id}
								name={getMeta(c.type)?.label ?? c.type}
								title={`${c.id}, ${c.commits} updates`}
								meta={`${c.perSec.toFixed(1)} per second, ${c.avgMs.toFixed(2)} ms`}
								data-hot={c.perSec >= 2 || undefined}
							/>
						))}
					</Lines>
					<Action tone="quiet" onClick={resetCosts}>
						Reset measurements
					</Action>
				</>
			)}

			<Label>
				Log, {visibleLogs.length} of {logs.length}
			</Label>
			<Field label="Lowest level">
				<Select
					aria-label="Minimum log level"
					value={minLevel}
					options={LOG_LEVELS.map((l) => ({ value: l, label: l }))}
					onChange={(v) => setMinLevel(v as LogLevel)}
				/>
			</Field>
			<Field label="Source">
				<Input
					aria-label="Filter by target"
					value={targetText}
					onChange={(e) => {
						setTargetText(e.currentTarget.value);
						setChip(null);
					}}
				/>
			</Field>
			<Actions>
				{LOG_CHIPS.map((c) => (
					<Action
						key={c.id}
						tone="quiet"
						aria-pressed={chip === c.id}
						onClick={() => setChip((cur) => (cur === c.id ? null : c.id))}
					>
						{c.label}
					</Action>
				))}
			</Actions>
			{visibleLogs.length === 0 ? (
				<Note>No log lines match.</Note>
			) : (
				// Scrolls on its own, so it takes focus for the arrow keys.
				// oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
				<div className="st-log st-help" role="log" aria-label="Log lines" tabIndex={0}>
					{visibleLogs.map((r, i) => (
						<div key={`${r.ts_ms}-${i}`} data-level={r.level}>
							{formatLogLine(r)}
						</div>
					))}
				</div>
			)}
		</>
	);
}
