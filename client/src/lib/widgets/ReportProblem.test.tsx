import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';

vi.mock('../diag', () => ({ getProcessDiagnostics: vi.fn() }));
vi.mock('../appUpdate', () => ({ openReleasePage: vi.fn() }));
// The structured-log adapter (lib/logs.ts): backlog + live stream + log path + reveal. `subscribeLogs`
// captures its callback so a test can push a live record through.
const unlistenLogs = vi.fn();
vi.mock('../logs', () => ({
	getLogs: vi.fn(() => Promise.resolve([])),
	subscribeLogs: vi.fn(() => Promise.resolve(unlistenLogs)),
	getLogFilePath: vi.fn(() => Promise.resolve(null)),
	revealLogDir: vi.fn(() => Promise.resolve(true))
}));

// The two overlay helpers the report uses: monitor list (with stable keys) + clipboard.
vi.mock('../overlay', () => ({
	studioMonitorOptions: vi.fn(() => Promise.resolve([])),
	copyToClipboard: vi.fn(() => Promise.resolve(true))
}));

import ReportProblem from './ReportProblem';
import { openReleasePage } from '../appUpdate';
import { getProcessDiagnostics } from '../diag';
import { getLogFilePath, getLogs, revealLogDir } from '../logs';
import { copyToClipboard, studioMonitorOptions } from '../overlay';
import type { LogRecord } from '../core/logs';

const logRec = (over: Partial<LogRecord> = {}): LogRecord => ({
	ts_ms: 1_700_000_000_000,
	level: 'info',
	target: 'sensors',
	message: 'tick',
	...over
});

const flush = () => act(async () => undefined);

beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(getLogs).mockResolvedValue([]);
	vi.mocked(getLogFilePath).mockResolvedValue(null);
	vi.mocked(studioMonitorOptions).mockResolvedValue([]);
	vi.mocked(copyToClipboard).mockResolvedValue(true);
	vi.mocked(getProcessDiagnostics).mockResolvedValue(null);
});

describe('ReportProblem', () => {
	const backlog = [
		logRec({ level: 'debug', target: 'sensors', message: 'debug noise' }),
		logRec({ level: 'warn', target: 'ha', message: 'ha warned' }),
		logRec({ level: 'info', target: 'watchdog', message: 'stall 900ms' }),
		logRec({
			level: 'info',
			target: 'client',
			fields: { component: 'overlay', window: 'main' },
			message: 'refit start (main)'
		})
	];

	it('opens the log folder, and the page to report on', async () => {
		const { getByRole } = render(<ReportProblem appVersion={null} />);
		fireEvent.click(getByRole('button', { name: 'Open log folder' }));
		expect(revealLogDir).toHaveBeenCalledTimes(1);
		fireEvent.click(getByRole('button', { name: 'Open an issue' }));
		expect(openReleasePage).toHaveBeenCalledWith(expect.stringMatching(/widgetsack\/issues\/new$/));
		await flush();
	});

	it('ignores a log path that arrives after the panel closed', async () => {
		let found!: (path: string) => void;
		vi.mocked(getLogFilePath).mockReturnValue(new Promise((resolve) => (found = resolve)));
		const { unmount, container } = render(<ReportProblem appVersion={null} />);
		unmount();
		await act(async () => found('C:/logs/late.log'));
		expect(container.textContent).not.toContain('late.log');
	});

	it('"Copy diagnostics" composes the report from version, monitors, process and logs', async () => {
		vi.mocked(getLogs).mockResolvedValue(backlog);
		vi.mocked(getLogFilePath).mockResolvedValue('C:/logs/widgetsack.log');
		vi.mocked(studioMonitorOptions).mockResolvedValue([
			{
				key: 'default',
				label: 'DISPLAY1 (primary)',
				name: 'DISPLAY1',
				w: 1920,
				h: 1080,
				desk: { x: 0, y: 0, w: 1920, h: 1080 },
				at: { x: 0, y: 0 }
			}
		]);
		vi.mocked(getProcessDiagnostics).mockResolvedValue({
			pid: 7,
			cpuPercent: 1,
			memBytes: 1048576,
			virtualBytes: 2097152,
			uptimeSecs: 5,
			cpus: 4
		});
		const { findByText, getByRole } = render(<ReportProblem appVersion="9.9.9" />);
		await flush();
		fireEvent.click(getByRole('button', { name: /Copy diagnostics/ }));
		expect(await findByText('Diagnostics copied.')).toBeTruthy();
		const text = vi.mocked(copyToClipboard).mock.calls[0][0];
		expect(text).toContain('widgetsack diagnostics · v9.9.9');
		expect(text).toContain('log file: C:/logs/widgetsack.log');
		expect(text).toContain('- default: DISPLAY1 (primary) [DISPLAY1 1920×1080]');
		expect(text).toContain('pid 7 ·');
		// Trace lines (watchdog + overlay refit) ride along regardless of level; debug noise does not.
		expect(text).toContain('watchdog: stall 900ms');
		expect(text).toContain('client: refit start (main) component=overlay window=main');
		expect(text).toContain('ha: ha warned');
		expect(text).not.toContain('debug noise');
	});

	it('reports a failed copy and tolerates a missing monitor bridge', async () => {
		vi.mocked(studioMonitorOptions).mockRejectedValue(new Error('no tauri'));
		vi.mocked(copyToClipboard).mockResolvedValue(false);
		const { findByText, getByRole } = render(<ReportProblem appVersion={null} />);
		fireEvent.click(getByRole('button', { name: /Copy diagnostics/ }));
		expect(await findByText('Could not copy the diagnostics.')).toBeTruthy();
		expect(vi.mocked(copyToClipboard).mock.calls[0][0]).toContain('(none reported)');
	});
});
