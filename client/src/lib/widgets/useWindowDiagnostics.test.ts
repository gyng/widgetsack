import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { createTelemetryHub } from '../core/telemetry';
import { startDiagResponder, startMemoryTrail } from '../diag';
import { useWindowDiagnostics } from './useWindowDiagnostics';

const stop = vi.hoisted(() => ({ responder: vi.fn(), trail: vi.fn() }));
vi.mock('../diag', () => ({
	startDiagResponder: vi.fn(() => stop.responder),
	startMemoryTrail: vi.fn(() => stop.trail)
}));

it('always answers Diagnostics, and logs memory only when asked to', () => {
	const hub = createTelemetryHub();
	const { rerender, unmount } = renderHook((trail) => useWindowDiagnostics(hub, trail), {
		initialProps: false
	});
	expect(vi.mocked(startDiagResponder).mock.lastCall![0]()).toBe(hub);
	expect(startMemoryTrail).not.toHaveBeenCalled();
	rerender(true);
	expect(vi.mocked(startMemoryTrail).mock.lastCall![0]()).toBe(hub);
	rerender(false);
	expect(stop.trail).toHaveBeenCalledOnce();
	expect(stop.responder).not.toHaveBeenCalled();
	unmount();
	expect(stop.responder).toHaveBeenCalledOnce();
});
