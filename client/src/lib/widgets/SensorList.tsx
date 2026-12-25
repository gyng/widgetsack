// A live list of sensors and their current values. Each row subscribes to one sensor via useSensor, so
// values tick in place. Ids come from the union of the hub's seen sensors + every source's catalog (so
// not-yet-emitted sensors show too, with the reason they have no value). Optionally: a filter field with a one-line summary, groups
// that open and close by source, and the source's name per row in the flat list.
import { memo, useEffect, useState } from 'react';
import { useSensor } from './useSensor';
import { useSensorRowVisibility } from './useSensorRowVisibility';
import {
	displaySensorValue,
	filterSensorIds,
	groupSensorIds,
	statusSensorOf,
	whyNoValue
} from '../core/sensorList';
import type { SensorActivity } from '../core/sensorActivity';
import type { TelemetryHub } from '../core/telemetry';
import { Hidden, Input, Note, Section } from '../studio/kit';
import './SensorList.css';

// Memoized: a catalog can be hundreds of rows, each with its own live useSensor subscription. Without
// memo, any SensorList parent re-render (Studio, on any interaction) reconciles every row;
// memo keeps a re-render scoped to the rows whose own sensor actually ticked (or whose props changed).
const SensorRow = memo(function SensorRow({
	hub,
	id,
	badge,
	activity
}: {
	hub: TelemetryHub;
	id: string;
	badge?: string | null;
	activity?: SensorActivity | null;
}) {
	const { ref, visible, seen } = useSensorRowVisibility();
	const state = useSensor(hub, id, visible);
	const missing = !state.value || (state.value.kind === 'text' && state.value.value === '');
	const value = displaySensorValue(id, state.value);
	return (
		<div ref={ref} className="st-sensor" data-sensor-row={id} title={id}>
			<span className="st-item-name" title={activity ? `${id}: ${activity.reason}` : undefined}>
				{id}
			</span>
			{badge && (
				<span className="st-mute" title={`from the ${badge} plugin`}>
					{badge}
				</span>
			)}
			{activity &&
				// Only a sensor a widget needs is called out; the other two states are the quiet norm.
				(activity.referenced ? (
					<span className="st-mute" title={activity.reason}>
						In use
					</span>
				) : (
					<Hidden>{activity.active ? 'Always on' : 'On demand'}</Hidden>
				))}
			{missing ? (
				seen && <NoValue hub={hub} id={id} live={visible} />
			) : (
				<span className="st-mute st-sensor-value" title={value}>
					{value}
				</span>
			)}
		</div>
	);
});

/** Longer than any local sensor takes. */
const PATIENCE_MS = 5000;

function NoValue({ hub, id, live }: { hub: TelemetryHub; id: string; live: boolean }) {
	const [waited, setWaited] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setWaited(true), PATIENCE_MS);
		return () => clearTimeout(timer);
	}, []);
	const source = statusSensorOf(id);
	const { value } = useSensor(hub, source ?? '', live && source !== null);
	const text = whyNoValue(id, value?.kind === 'text' ? value.value : null, waited);
	return (
		<span
			className="st-mute st-sensor-value"
			data-missing={waited ? 'settled' : 'reading'}
			title={text}
		>
			{text}
		</span>
	);
}

type Props = {
	hub: TelemetryHub;
	ids: string[];
	/** Show a filter box + live count above the list (the Sensors page). */
	filter?: boolean;
	/** Group the rows into collapsible sections by this label (e.g. source). Implies the source is
	 * shown in the group header, so per-row badges are suppressed. */
	groupFor?: (id: string) => string;
	/** Plugin name for a sensor id (→ a "from X" badge) in the flat (ungrouped) list, or null. */
	badgeFor?: (id: string) => string | null;
	/** Per-sensor "stays active after the studio closes?" verdict (→ quiet text + why tooltip). */
	activityFor?: (id: string) => SensorActivity | null;
};

export default function SensorList({
	hub,
	ids,
	filter = false,
	groupFor,
	badgeFor,
	activityFor
}: Props) {
	const [query, setQuery] = useState('');
	const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

	const grid = (list: string[]) => (
		<div className="st-sensors">
			{list.map((id) => (
				// In grouped mode the header carries the source, so the per-row name is suppressed.
				<SensorRow
					key={id}
					hub={hub}
					id={id}
					badge={groupFor ? null : (badgeFor?.(id) ?? null)}
					activity={activityFor?.(id) ?? null}
				/>
			))}
		</div>
	);

	if (!filter) return ids.length ? grid(ids) : <Note>No sensors yet.</Note>;

	const shown = filterSensorIds(ids, query);
	const count = shown.length === ids.length ? `${ids.length}` : `${shown.length} / ${ids.length}`;
	// "What survives the studio closing": used by widgets / cheap and always on / sampled on demand.
	const verdicts = activityFor ? ids.map((id) => activityFor(id)) : [];
	const used = verdicts.filter((v) => v?.referenced).length;
	const active = verdicts.filter((v) => v?.active).length;

	return (
		<>
			<div className="st-sensor-filter">
				<Input
					type="search"
					value={query}
					placeholder="Filter sensors"
					aria-label="Filter sensors"
					onChange={(e) => setQuery(e.currentTarget.value)}
				/>
			</div>
			{ids.length > 0 && (
				<p
					className="st-note"
					title={
						activityFor &&
						'Sensors in use and always-on sensors keep updating after you close the studio'
					}
				>
					{count} sensors
					{activityFor &&
						` · ${used} in use · ${active - used} always on · ${ids.length - active} on demand`}
				</p>
			)}
			{shown.length === 0 ? (
				<Note>{ids.length === 0 ? 'No sensors yet.' : 'No sensors match.'}</Note>
			) : groupFor ? (
				<div className="st-sensor-groups">
					{groupSensorIds(shown, groupFor).map((g) => (
						<Section
							key={g.label}
							title={g.label}
							meta={g.ids.length}
							open={!collapsed.has(g.label)}
							onToggle={(open) =>
								setCollapsed((prev) => {
									const next = new Set(prev);
									if (open) next.delete(g.label);
									else next.add(g.label);
									return next;
								})
							}
						>
							{grid(g.ids)}
						</Section>
					))}
				</div>
			) : (
				grid(shown)
			)}
		</>
	);
}
