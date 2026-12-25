// What a bug report needs: a text with the version, monitors, process and recent warnings
// (core/diagnosticsReport.ts), the page to file it on, and the log folder.
import { useEffect, useState } from 'react';
import { openReleasePage } from '../appUpdate';
import { composeDiagnosticsReport, type ReportMonitor } from '../core/diagnosticsReport';
import { getProcessDiagnostics } from '../diag';
import { getLogFilePath, revealLogDir } from '../logs';
import { copyToClipboard, studioMonitorOptions } from '../overlay';
import { Action, Actions, Note } from '../studio/kit';
import { useLogs } from './useLogs';

export default function ReportProblem({ appVersion }: { appVersion: string | null }) {
	const logs = useLogs();
	const [logPath, setLogPath] = useState<string | null>(null);
	const [copied, setCopied] = useState<boolean | null>(null);
	useEffect(() => {
		let alive = true;
		void getLogFilePath().then((path) => {
			if (alive) setLogPath(path);
		});
		return () => {
			alive = false;
		};
	}, []);
	const copy = async () => {
		let monitors: ReportMonitor[] = [];
		try {
			monitors = await studioMonitorOptions();
		} catch {
			/* no monitor bridge (tests / browser): the report says so */
		}
		const text = composeDiagnosticsReport({
			appVersion,
			now: Date.now(),
			monitors,
			process: await getProcessDiagnostics(),
			logs,
			logFilePath: logPath
		});
		setCopied(await copyToClipboard(text));
	};
	return (
		<>
			<Note>
				Copy the diagnostics, then paste them into an issue on GitHub. They hold the version, your
				monitors and recent warnings, so look through them first: issues are public.
			</Note>
			<Actions>
				<Action onClick={() => void copy()}>Copy diagnostics</Action>
				<Action
					onClick={() => void openReleasePage('https://github.com/gyng/widgetsack/issues/new')}
				>
					Open an issue
				</Action>
				<Action tone="quiet" onClick={() => void revealLogDir()}>
					Open log folder
				</Action>
			</Actions>
			<div aria-live="polite">
				{copied !== null && (
					<Note>{copied ? 'Diagnostics copied.' : 'Could not copy the diagnostics.'}</Note>
				)}
			</div>
		</>
	);
}
