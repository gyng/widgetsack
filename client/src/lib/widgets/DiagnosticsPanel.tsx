// Studio Diagnostics panel (settings → Diagnostics): polls every window over the diag bridge and shows
// each one's JS heap, retained now-playing sessions + album-art bytes, sensor counts, and DOM size —
// so a memory leak shows up as a climbing heap (and a climbing "art" total is the media-store
// fingerprint). The window LIST comes from the backend (list_window_labels), not the JS reports, so a
// window whose webview crashed — and therefore stopped reporting — still appears (marked "not
// responding") instead of vanishing. Its recovery controls (open devtools, drop click-through) go
// through the backend too, so they work even when that window's own JS is dead. All cross-window
// plumbing lives in lib/diag.ts; the folds/shapes in core/diagnostics.ts. "Copy diagnostics" composes a text report
// (core/diagnosticsReport.ts) for a bug report — version, monitors, host process, and the
// watchdog / display-watch / overlay-refit trail plus recent warnings.
import { useEffect, useState } from 'react';
import { composeDiagnosticsReport, type ReportMonitor } from '../core/diagnosticsReport';
import { getLogFilePath, revealLogDir } from '../logs';
import { copyToClipboard, studioMonitorOptions } from '../overlay';
import { heapUsedFraction } from '../core/diagnostics';
import { formatBytes } from '../core/format';
import { getMeta } from '../core/widget';
import { formatDuration } from '../core/timer';
import { openDevtoolsFor, reloadWindow, setWindowInteractive } from '../diag';
import { useDiagnostics } from './useDiagnostics';
import { useLogs } from './useLogs';
import { Busy, Action, Actions, Field, Label, Note, Switch } from '../studio/kit';
import { Fact, Line, Lines } from './settingsRows';

type Props = { appVersion?: string | null };

export default function DiagnosticsPanel({ appVersion = null }: Props) {
	const { rows, proc, timings, costs, resetCosts } = useDiagnostics();
	// Local mirror of the click-through toggle we last sent each overlay (the overlay owns the truth;
	// this just reflects the control state).
	const [interactive, setInteractive] = useState<Record<string, boolean>>({});
	const logs = useLogs();
	const [logPath, setLogPath] = useState<string | null>(null);
	const [copyStatus, setCopyStatus] = useState<string | null>(null);

	useEffect(() => {
		let alive = true;
		void getLogFilePath().then((p) => {
			if (alive) setLogPath(p);
		});
		return () => {
			alive = false;
		};
	}, []);

	const toggleInteractive = (label: string, value: boolean): void => {
		setInteractive((m) => ({ ...m, [label]: value }));
		void setWindowInteractive(label, value);
	};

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

			<Note>The log itself is in Inbox, Logs.</Note>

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
		</>
	);
}
