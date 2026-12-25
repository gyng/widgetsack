// The backend's structured log as it grows: the backlog on mount, then the live stream.
import { useEffect, useState } from 'react';
import { mergeLogBacklog, type LogRecord } from '../core/logs';
import { getLogs, subscribeLogs } from '../logs';

/** Lines kept here; matches the backend's ring buffer. */
const LOG_KEEP = 1000;

export function useLogs(): LogRecord[] {
	const [logs, setLogs] = useState<LogRecord[]>([]);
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
		return () => {
			alive = false;
			void off.then((un) => un());
		};
	}, []);
	return logs;
}
