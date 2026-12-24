// Test helpers: a telemetry hub around a component, and readings for it.
import type { ReactElement } from 'react';
import { act, render } from '@testing-library/react';
import { createTelemetryHub, type TelemetryHub } from '../core/telemetry';
import { TelemetryHubContext } from './telemetryContext';

export const renderWithHub = (ui: ReactElement, hub: TelemetryHub | null = createTelemetryHub()) =>
	render(<TelemetryHubContext value={hub}>{ui}</TelemetryHubContext>);

/** Ingest one reading per sensor and let React show it. The kind follows from the value: a number is a
 * scalar, a string is text, anything else is JSON. */
export function feed(hub: TelemetryHub, readings: Record<string, unknown>, ts_ms = 0): void {
	act(() => {
		for (const [sensor, value] of Object.entries(readings))
			hub.ingest({
				sensor,
				ts_ms,
				value:
					typeof value === 'number'
						? { kind: 'scalar', value }
						: typeof value === 'string'
							? { kind: 'text', value }
							: { kind: 'json', value }
			});
	});
}
