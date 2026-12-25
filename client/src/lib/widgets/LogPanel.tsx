// The app's log, newest first, narrowed by level and source.
import { useEffect, useState } from 'react';
import { LOG_CHIPS, filterLogs, formatLogLine, matchesChip } from '../core/diagnosticsReport';
import { LOG_LEVELS, type LogLevel } from '../core/logs';
import { getLogFilePath, revealLogDir } from '../logs';
import { Action, Actions, Field, Input, Note } from '../studio/kit';
import Select from './Select';
import { useLogs } from './useLogs';

const LOG_SHOW = 200;
const LEVEL_NAMES: Record<LogLevel, string> = {
	trace: 'Everything',
	debug: 'Debug',
	info: 'Info',
	warn: 'Warnings',
	error: 'Errors'
};

export default function LogPanel() {
	const logs = useLogs();
	const [minLevel, setMinLevel] = useState<LogLevel>('warn');
	const [targetText, setTargetText] = useState('');
	const [chip, setChip] = useState<string | null>(null);
	const [logPath, setLogPath] = useState<string | null>(null);
	useEffect(() => {
		let alive = true;
		void getLogFilePath().then((p) => alive && setLogPath(p));
		return () => {
			alive = false;
		};
	}, []);

	// A chip narrows to its target (+ component) at the chosen level; otherwise the free-text filter.
	const activeChip = LOG_CHIPS.find((c) => c.id === chip);
	const visible = (
		activeChip
			? filterLogs(logs, { minLevel, target: '' }).filter((r) => matchesChip(r, activeChip))
			: filterLogs(logs, { minLevel, target: targetText })
	)
		.slice(-LOG_SHOW)
		.reverse();
	return (
		<>
			<Field label="Show from">
				<Select
					aria-label="Minimum log level"
					value={minLevel}
					options={LOG_LEVELS.map((l) => ({ value: l, label: LEVEL_NAMES[l] }))}
					onChange={(v) => setMinLevel(v as LogLevel)}
				/>
			</Field>
			<Field label="Source">
				<Input
					aria-label="Filter by source"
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
			{visible.length === 0 ? (
				<Note>{logs.length ? 'No log lines match.' : 'The log is empty.'}</Note>
			) : (
				<div className="st-log st-help" role="log" aria-live="off" aria-label="Log lines">
					{visible.map((r, i) => (
						<div key={`${r.ts_ms}-${visible.length - i}`} data-level={r.level}>
							{formatLogLine(r)}
						</div>
					))}
				</div>
			)}
			{logs.length > 0 && (
				<Note>
					{visible.length} of {logs.length} lines, newest first.
				</Note>
			)}
			<Actions>
				<Action tone="quiet" onClick={() => void revealLogDir()} title={logPath ?? undefined}>
					Open log folder
				</Action>
			</Actions>
		</>
	);
}
