import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { createTelemetryHub, type TelemetryHub } from '../core/telemetry';
import { TelemetryHubContext } from './telemetryContext';

// Mock the outer-ring deps: the LLM Tauri command, the TTS adapter, and the window-role check. The
// prompt builder (core/llm) and the schedule math (core/schedule) stay REAL so we verify the
// snapshot→prompt→complete flow and the interval/cron scheduling.
const llmComplete = vi.fn();
const stopSpeech = vi.fn();
const speakOwned = vi.fn<(text: string) => () => void>(() => stopSpeech);
const isStudioWindow = vi.fn(() => false);
vi.mock('./plugins/llm-commands', () => ({ llmComplete: (...a: unknown[]) => llmComplete(...a) }));
vi.mock('./plugins/llm-tts', () => ({ speakOwned: (t: string) => speakOwned(t) }));
vi.mock('../overlay', () => ({ isStudioWindow: () => isStudioWindow() }));

import { setMessages } from '../core/i18n';
import { useAssistant, type AssistantConfig } from './useAssistant';

let hub: TelemetryHub;

function wrapper({ children }: { children: ReactNode }) {
	return createElement(TelemetryHubContext.Provider, { value: hub }, children);
}

const cfg = (over: Partial<AssistantConfig> = {}): AssistantConfig => ({
	prompt: 'Summarize',
	schedule: '',
	sensors: 'auto',
	...over
});

beforeEach(() => {
	vi.useFakeTimers();
	hub = createTelemetryHub();
	llmComplete.mockResolvedValue('  the briefing  ');
	isStudioWindow.mockReturnValue(false);
	// A previous test's auto-cleanup unmount may have stopped its speech after clearAllMocks ran.
	stopSpeech.mockClear();
});
afterEach(() => {
	vi.clearAllTimers();
	vi.useRealTimers();
	vi.clearAllMocks();
});

describe('useAssistant', () => {
	it('asks for an answer in the language of the app', async () => {
		setMessages('de', {});
		const { result } = renderHook(() => useAssistant(cfg()), { wrapper });
		await act(async () => result.current.refresh());
		setMessages('en', {});
		expect(llmComplete.mock.calls[0]![0][0].content).toContain('Reply in Deutsch');
	});

	it('refresh() snapshots the hub, calls the provider, and trims the result', async () => {
		hub.ingest({ sensor: 'cpu.total', ts_ms: 1, value: { kind: 'scalar', value: 42.37 } });
		hub.ingest({ sensor: 'proc.cpu.top.name', ts_ms: 1, value: { kind: 'text', value: 'node' } });
		const { result } = renderHook(() => useAssistant(cfg()), { wrapper });

		await act(async () => {
			await result.current.refresh();
		});

		expect(llmComplete).toHaveBeenCalledOnce();
		const [messages, opts] = llmComplete.mock.calls[0]!;
		expect(opts).toEqual({ temperature: 0.4, maxTokens: 200 });
		// The user message carries the rounded scalar (42.4) and the text reading.
		const userMsg = (messages as { role: string; content: string }[]).find(
			(m) => m.role === 'user'
		)!;
		expect(userMsg.content).toContain('42.4'); // scalar rounded to 1dp
		expect(userMsg.content).toContain('node');
		expect(result.current.text).toBe('the briefing'); // trimmed
		expect(result.current.busy).toBe(false);
		expect(result.current.error).toBe('');
	});

	it('only includes present, scalar/text sensors from a custom CSV (absent + non-readable skipped)', async () => {
		hub.ingest({ sensor: 'gpu.util', ts_ms: 1, value: { kind: 'scalar', value: 80 } });
		// A series-valued sensor has no scalar/text reading → readingOf returns null → it's skipped.
		hub.ingest({ sensor: 'cpu.cores', ts_ms: 1, value: { kind: 'series', value: [1, 2, 3] } });
		const { result } = renderHook(
			() => useAssistant(cfg({ sensors: 'gpu.util, cpu.cores, missing.id' })),
			{ wrapper }
		);
		await act(async () => {
			await result.current.refresh();
		});
		const userMsg = (llmComplete.mock.calls[0]![0] as { role: string; content: string }[]).find(
			(m) => m.role === 'user'
		)!;
		expect(userMsg.content).toContain('gpu.util');
		expect(userMsg.content).not.toContain('cpu.cores'); // series reading skipped
		expect(userMsg.content).not.toContain('missing.id');
	});

	it('holds a live subscription on the snapshot ids so demand-gated sensors get polled', () => {
		// The auto list includes demand-gated ids (gpu.*, proc.*.top); with no other widget bound to
		// them the backend would never poll them — so the hook itself must register the demand.
		const { rerender, unmount } = renderHook((c: AssistantConfig) => useAssistant(c), {
			initialProps: cfg({ sensors: 'auto' }),
			wrapper
		});
		expect(hub.activeSensorIds()).toEqual(
			expect.arrayContaining(['cpu.total', 'gpu.util', 'proc.cpu.top.name'])
		);
		// A custom CSV swaps the demand to exactly those ids.
		rerender(cfg({ sensors: 'gpu.temp, disk.C.used' }));
		expect(hub.activeSensorIds().sort()).toEqual(['disk.C.used', 'gpu.temp']);
		unmount();
		expect(hub.activeSensorIds()).toEqual([]);
	});

	it('speaks the result when speak is enabled', async () => {
		const { result } = renderHook(() => useAssistant(cfg({ speak: true })), { wrapper });
		await act(async () => {
			await result.current.refresh();
		});
		expect(speakOwned).toHaveBeenCalledWith('the briefing');
	});

	it('stops its own speech when the widget unmounts', async () => {
		const { result, unmount } = renderHook(() => useAssistant(cfg({ speak: true })), { wrapper });
		await act(async () => {
			await result.current.refresh();
		});
		expect(stopSpeech).not.toHaveBeenCalled();
		unmount();
		expect(stopSpeech).toHaveBeenCalledOnce();
	});

	it('surfaces a provider error and clears busy', async () => {
		llmComplete.mockRejectedValueOnce(new Error('rate limited'));
		const { result } = renderHook(() => useAssistant(cfg()), { wrapper });
		await act(async () => {
			await result.current.refresh();
		});
		expect(result.current.error).toContain('rate limited');
		expect(result.current.busy).toBe(false);
		expect(result.current.text).toBe('');
	});

	it('auto-generates after the first-delay on the overlay (interval schedule)', async () => {
		renderHook(() => useAssistant(cfg({ schedule: '30s' })), { wrapper });
		expect(llmComplete).not.toHaveBeenCalled(); // nothing before the first delay
		await act(async () => {
			await vi.advanceTimersByTimeAsync(3000); // FIRST_DELAY_MS
		});
		expect(llmComplete).toHaveBeenCalledTimes(1);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(30_000); // one interval tick
		});
		expect(llmComplete).toHaveBeenCalledTimes(2);
	});

	it.each(['manual', '', 'invalid schedule'])(
		'keeps %j manual until explicitly refreshed',
		async (schedule) => {
			const { result } = renderHook(() => useAssistant(cfg({ schedule })), { wrapper });
			await act(async () => vi.advanceTimersByTimeAsync(120_000));
			expect(llmComplete).not.toHaveBeenCalled();
			await act(async () => result.current.refresh());
			expect(llmComplete).toHaveBeenCalledOnce();
		}
	);

	it('does not run a daily cron on startup before its matching local minute', async () => {
		vi.setSystemTime(new Date(2026, 0, 5, 8, 59, 0));
		renderHook(() => useAssistant(cfg({ schedule: '0 9 * * *' })), { wrapper });
		await act(async () => vi.advanceTimersByTimeAsync(59_999));
		expect(llmComplete).not.toHaveBeenCalled();
		await act(async () => vi.advanceTimersByTimeAsync(1));
		expect(llmComplete).toHaveBeenCalledOnce();
		await act(async () => vi.advanceTimersByTimeAsync(30_000));
		expect(llmComplete).toHaveBeenCalledOnce();
	});

	it('floors a too-fast interval to the minimum (no API hammering)', async () => {
		renderHook(() => useAssistant(cfg({ schedule: '1s' })), { wrapper });
		await act(async () => {
			await vi.advanceTimersByTimeAsync(3000); // first delay fires once
		});
		expect(llmComplete).toHaveBeenCalledTimes(1);
		// A 1s schedule is floored to 15s — at +5s nothing more has fired.
		await act(async () => {
			await vi.advanceTimersByTimeAsync(5000);
		});
		expect(llmComplete).toHaveBeenCalledTimes(1);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(10_000); // now past the 15s floor
		});
		expect(llmComplete).toHaveBeenCalledTimes(2);
	});

	it('never overlaps slow provider calls and coalesces missed ticks into one trailing run', async () => {
		let resolveFirst!: (value: string) => void;
		llmComplete.mockImplementationOnce(
			() => new Promise<string>((resolve) => (resolveFirst = resolve))
		);
		renderHook(() => useAssistant(cfg({ schedule: '1s' })), { wrapper });
		await act(async () => {
			await vi.advanceTimersByTimeAsync(3000);
		});
		expect(llmComplete).toHaveBeenCalledTimes(1);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(45_000);
		});
		expect(llmComplete).toHaveBeenCalledTimes(1);
		await act(async () => {
			resolveFirst('first');
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(llmComplete).toHaveBeenCalledTimes(2);
	});

	it('unmounting before the first delay cancels the pending auto-generation', async () => {
		// Cleanup clears the first-delay timeout and every interval (which is also why the tick's
		// `!cancelled` guard can never observe cancelled=true — no timer survives to call it).
		const { unmount } = renderHook(() => useAssistant(cfg({ schedule: '30s' })), { wrapper });
		unmount();
		await act(async () => {
			await vi.advanceTimersByTimeAsync(60_000);
		});
		expect(llmComplete).not.toHaveBeenCalled();
	});

	it('unmounting during a request discards its speech and queued follow-up', async () => {
		let resolveFirst!: (value: string) => void;
		llmComplete.mockImplementationOnce(
			() => new Promise<string>((resolve) => (resolveFirst = resolve))
		);
		const { result, unmount } = renderHook(() => useAssistant(cfg({ speak: true })), { wrapper });
		let first!: Promise<void>;
		let trailing!: Promise<void>;
		act(() => {
			first = result.current.refresh();
			trailing = result.current.refresh();
		});
		expect(llmComplete).toHaveBeenCalledOnce();
		unmount();
		await act(async () => {
			resolveFirst('too late');
			await Promise.all([first, trailing]);
		});
		expect(speakOwned).not.toHaveBeenCalled();
		expect(llmComplete).toHaveBeenCalledOnce();
	});

	it('does NOT auto-generate in the studio (manual refresh only)', async () => {
		isStudioWindow.mockReturnValue(true);
		const { result } = renderHook(() => useAssistant(cfg({ schedule: '30s' })), { wrapper });
		await act(async () => {
			await vi.advanceTimersByTimeAsync(60_000);
		});
		expect(llmComplete).not.toHaveBeenCalled(); // no auto run
		await act(async () => {
			await result.current.refresh(); // but manual refresh still works
		});
		expect(llmComplete).toHaveBeenCalledOnce();
	});

	it('fires a cron schedule once per matching minute', async () => {
		vi.setSystemTime(new Date(2026, 5, 19, 10, 0, 0));
		renderHook(() => useAssistant(cfg({ schedule: '* * * * *' })), { wrapper });
		await act(async () => {
			await vi.advanceTimersByTimeAsync(3000); // first-delay run
		});
		expect(llmComplete).toHaveBeenCalledTimes(1);
		// The cron poller ticks every 30s; within the same minute it must NOT re-fire (dedup).
		await act(async () => {
			await vi.advanceTimersByTimeAsync(30_000);
		});
		expect(llmComplete).toHaveBeenCalledTimes(1);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(60_000);
		});
		expect(llmComplete).toHaveBeenCalledTimes(2);
	});

	it('runs a daily cron again on a later day at the same local clock time', async () => {
		vi.setSystemTime(new Date(2026, 0, 5, 9, 0, 0));
		renderHook(() => useAssistant(cfg({ schedule: '0 9 * * *' })), { wrapper });
		await act(async () => vi.advanceTimersByTimeAsync(3000));
		expect(llmComplete).toHaveBeenCalledOnce();
		vi.setSystemTime(new Date(2026, 0, 6, 9, 0, 0));
		await act(async () => vi.advanceTimersByTimeAsync(30_000));
		expect(llmComplete).toHaveBeenCalledTimes(2);
	});
});

it('ignores a provider failure after unmount', async () => {
	let reject!: (error: Error) => void;
	llmComplete.mockImplementationOnce(
		() =>
			new Promise((_, no) => {
				reject = no;
			})
	);
	const { result, unmount } = renderHook(() => useAssistant(cfg()), { wrapper });
	let pending!: Promise<void>;
	act(() => {
		pending = result.current.refresh();
	});
	unmount();
	await act(async () => {
		reject(new Error('late'));
		await pending;
	});
	expect(speakOwned).not.toHaveBeenCalled();
});
