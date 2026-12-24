import { useEffect } from 'react';
import type { TelemetryHub } from '../core/telemetry';
import { startDiagResponder, startMemoryTrail } from '../diag';

/** Every window answers Studio's Diagnostics page with its heap and counts, and obeys its commands.
 * `trail` also logs them at an interval, so that an unattended leak can be read back after a crash. It
 * sees only the JS heap: compare the renderer's memory in Task Manager for a native one. */
export function useWindowDiagnostics(hub: TelemetryHub, trail: boolean): void {
	useEffect(() => startDiagResponder(() => hub), [hub]);
	useEffect(() => (trail ? startMemoryTrail(() => hub) : undefined), [hub, trail]);
}
