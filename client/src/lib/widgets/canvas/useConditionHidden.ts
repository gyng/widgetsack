// React hook: which conditional containers are currently HIDDEN, recomputed whenever a referenced
// sensor changes. Unlike useSensors (which flattens json/series to null), this reads full SensorValue
// snapshots — needed because appOpen reads the json window-list sensor and HA conditions read json
// `.state`. The pure work lives in conditionVisibility.ts / condition.ts; this is the reactive glue.
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { SensorValue, TelemetryHub } from '../../core/telemetry';
import type { WindowDescriptor } from '../../core/windowMatch';
import { WINDOWS_SENSOR, type ConditionContext } from '../../core/condition';
import {
	type ConditionalNode,
	conditionSensorRefs,
	hiddenContainerIds
} from './conditionVisibility';

const NONE = '[]';

/** The open-window list carried by the WINDOWS_SENSOR json value (empty until first polled). */
function windowsOf(v: SensorValue | null | undefined): WindowDescriptor[] {
	return v && v.kind === 'json' && Array.isArray(v.value) ? (v.value as WindowDescriptor[]) : [];
}

/**
 * `active` gates the whole thing: in edit/preview (or the studio) we pass false so conditional
 * content always shows and stays editable, and nothing subscribes. On the passive overlay it's true.
 */
export function useConditionHidden(
	hub: TelemetryHub,
	conds: readonly ConditionalNode[],
	active: boolean
): ReadonlySet<string> {
	// Sensors to subscribe to — gated by `active` so the studio / edit mode doesn't keep a condition's
	// sensor marked active (demand-gating). Identity only changes when the conditions or active flag do.
	const refs = useMemo(
		() => (active && conds.length ? conditionSensorRefs(conds) : []),
		[active, conds]
	);

	const subscribe = useCallback(
		(cb: () => void) => {
			const unsubs = refs.map((id) => hub.sensor(id).subscribe(cb));
			return () => unsubs.forEach((u) => u());
		},
		[hub, refs]
	);
	// The outcome, not the readings: a reading that changes nothing must not render the overlay again.
	const outcome = useCallback(() => {
		if (!active || conds.length === 0) return NONE;
		const ctx: ConditionContext = {
			windows: windowsOf(hub.sensor(WINDOWS_SENSOR).getSnapshot().value),
			sensorValue: (id) => hub.sensor(id).getSnapshot().value
		};
		return JSON.stringify([...hiddenContainerIds(conds, ctx)]);
	}, [active, conds, hub]);
	const hidden = useSyncExternalStore(subscribe, outcome, outcome);

	return useMemo(() => new Set<string>(JSON.parse(hidden)), [hidden]);
}
