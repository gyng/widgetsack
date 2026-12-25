import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let logCb: ((r: LogRecord) => void) | null = null;
const unlistenLogs = vi.fn();
vi.mock('../logs', () => ({
	getLogs: vi.fn(),
	subscribeLogs: vi.fn((cb: (r: LogRecord) => void) => {
		logCb = cb;
		return Promise.resolve(unlistenLogs);
	}),
	getLogFilePath: vi.fn(),
	revealLogDir: vi.fn(() => Promise.resolve(true))
}));
import type { LogRecord } from '../core/logs';
import { getLogFilePath, getLogs, revealLogDir } from '../logs';
import LogPanel from './LogPanel';

const logRec = (over: Partial<LogRecord> = {}): LogRecord => ({
	ts_ms: 1_700_000_000_000,
	level: 'info',
	target: 'sensors',
	message: 'tick',
	...over
});
const flush = () => act(async () => undefined);
const hasText = (container: HTMLElement, text: string) =>
	[...container.querySelectorAll('p')].some((el) => el.textContent === text);
function pickLevel(level: string): void {
	fireEvent.click(screen.getByLabelText('Minimum log level'));
	fireEvent.click(screen.getByRole('option', { name: level }));
}

beforeEach(() => {
	vi.clearAllMocks();
	logCb = null;
	vi.mocked(getLogs).mockResolvedValue([]);
	vi.mocked(getLogFilePath).mockResolvedValue(null);
});

describe('LogPanel', () => {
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

	it('shows warn+ from the backlog by default, and lets the level filter widen it', async () => {
		vi.mocked(getLogs).mockResolvedValue(backlog);
		const { findByText, queryByText, container } = render(<LogPanel />);
		expect(await findByText(/ha: ha warned/)).toBeTruthy();
		expect(queryByText(/debug noise/)).toBeNull();
		expect(queryByText(/stall 900ms/)).toBeNull();
		expect(hasText(container, '1 of 4 lines, newest first.')).toBeTruthy();
		pickLevel('Errors');
		expect(hasText(container, 'No log lines match.')).toBe(true);
		pickLevel('Debug');
		expect(queryByText(/debug noise/)).toBeTruthy();
		expect(queryByText(/stall 900ms/)).toBeTruthy();
		await flush();
	});

	it('says when the log is empty', async () => {
		const { container } = render(<LogPanel />);
		await flush();
		expect(hasText(container, 'The log is empty.')).toBe(true);
		expect(container.textContent).not.toContain('newest first');
	});

	it('quick chips narrow to their target (+ component) and toggle off again', async () => {
		vi.mocked(getLogs).mockResolvedValue(backlog);
		const { findByText, getByRole, queryByText } = render(<LogPanel />);
		await findByText(/ha warned/);
		pickLevel('Everything');
		const watchdog = getByRole('button', { name: 'watchdog' });
		fireEvent.click(watchdog);
		expect(watchdog.getAttribute('aria-pressed')).toBe('true');
		expect(queryByText(/stall 900ms/)).toBeTruthy();
		expect(queryByText(/ha warned/)).toBeNull();
		// The client chip requires the overlay component.
		fireEvent.click(getByRole('button', { name: 'client · overlay' }));
		expect(queryByText(/refit start/)).toBeTruthy();
		expect(queryByText(/stall 900ms/)).toBeNull();
		// Clicking the active chip clears it → everything at trace+ is back.
		fireEvent.click(getByRole('button', { name: 'client · overlay' }));
		expect(queryByText(/stall 900ms/)).toBeTruthy();
		expect(queryByText(/ha warned/)).toBeTruthy();
		await flush();
	});

	it('the target text filter matches targets and clears any chip', async () => {
		vi.mocked(getLogs).mockResolvedValue(backlog);
		const { findByText, getByLabelText, getByRole, queryByText } = render(<LogPanel />);
		await findByText(/ha warned/);
		pickLevel('Everything');
		fireEvent.click(getByRole('button', { name: 'watchdog' }));
		fireEvent.change(getByLabelText('Filter by source'), { target: { value: 'ha' } });
		expect(getByRole('button', { name: 'watchdog' }).getAttribute('aria-pressed')).toBe('false');
		expect(queryByText(/ha warned/)).toBeTruthy();
		expect(queryByText(/stall 900ms/)).toBeNull();
		await flush();
	});

	it('appends live records from the stream and shows the empty stub when nothing matches', async () => {
		const { findByText, queryByText, unmount } = render(<LogPanel />);
		expect(await findByText('The log is empty.')).toBeTruthy();
		act(() => logCb?.(logRec({ level: 'error', target: 'panic', message: 'boom' })));
		expect(queryByText(/panic: boom/)).toBeTruthy();
		unmount();
		await flush();
		expect(unlistenLogs).toHaveBeenCalled();
		// After unmount the alive guard drops late records without a setState on the dead tree.
		expect(() => logCb?.(logRec({ level: 'error', message: 'late' }))).not.toThrow();
	});

	it('keeps a live record that streamed in before the backlog reply (merge, not replace)', async () => {
		let resolveLogs!: (l: LogRecord[]) => void;
		vi.mocked(getLogs).mockReturnValueOnce(new Promise((r) => (resolveLogs = r)));
		const { findByText, container } = render(<LogPanel />);
		await flush();
		const shared = logRec({ level: 'warn', target: 'ha', message: 'in both' });
		act(() => logCb?.(shared));
		act(() => logCb?.(logRec({ level: 'error', target: 'panic', message: 'after snapshot' })));
		await act(async () => {
			resolveLogs([logRec({ level: 'warn', target: 'old', message: 'backlog only' }), shared]);
		});
		expect(await findByText(/panic: after snapshot/)).toBeTruthy();
		expect(hasText(container, '3 of 3 lines, newest first.')).toBeTruthy();
	});

	it('ignores a backlog / log-path read that resolves after unmount (alive guard)', async () => {
		let resolveLogs: ((l: LogRecord[]) => void) | undefined;
		let resolvePath: ((p: string | null) => void) | undefined;
		vi.mocked(getLogs).mockImplementationOnce(
			() =>
				new Promise((r) => {
					resolveLogs = r;
				})
		);
		vi.mocked(getLogFilePath).mockImplementationOnce(
			() =>
				new Promise((r) => {
					resolvePath = r;
				})
		);
		const { unmount } = render(<LogPanel />);
		await flush();
		unmount();
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		await act(async () => {
			resolveLogs?.([logRec({ level: 'error', message: 'late' })]);
			resolvePath?.('C:/late.log');
		});
		expect(errorSpy).not.toHaveBeenCalled();
		errorSpy.mockRestore();
	});

	it('puts the newest line first', async () => {
		vi.mocked(getLogs).mockResolvedValue([
			logRec({ level: 'error', message: 'first' }),
			logRec({ level: 'error', message: 'second' })
		]);
		render(<LogPanel />);
		await flush();
		const lines = [...screen.getByRole('log').children].map((line) => line.textContent);
		expect(lines[0]).toContain('second');
		expect(lines[1]).toContain('first');
	});

	it('opens the log folder', async () => {
		vi.mocked(getLogFilePath).mockResolvedValue('C:/logs/widgetsack.log');
		render(<LogPanel />);
		fireEvent.click(await screen.findByTitle('C:/logs/widgetsack.log'));
		expect(revealLogDir).toHaveBeenCalledOnce();
	});
});
