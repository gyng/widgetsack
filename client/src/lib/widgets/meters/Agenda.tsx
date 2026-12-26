// Self-sourcing Agenda meter (binds:'none'): the upcoming events from an ICS feed. Like Connections it
// reads the hub from context and subscribes to the `agenda.list` JSON sensor (which demand-gates the
// backend poll AND carries the data). The proxy fetches the feed; a shared worker expands it.
// It rides the shared minute clock (useNow) so the relative "when" labels stay current. BARE DOM;
// styled via --np-*.
import { useContext, type CSSProperties } from 'react';
import { TelemetryHubContext } from '../telemetryContext';
import { useNow } from '../useNow';
import {
	parseAgendaList,
	parseAgendaFeedback,
	upcomingEvents,
	formatEventWhen
} from '../../core/agenda';
import { feedNotice } from '../../core/feedNotice';
import type { SensorState } from '../../core/telemetry';
import { useSensor } from '../useSensor';
import './Agenda.css';

const LIST = 'agenda.list';
const textOf = (s: SensorState): string | null => (s.value?.kind === 'text' ? s.value.value : null);

type Props = { title?: string; maxRows?: number; color?: string };

export default function Agenda({ title = '', maxRows = 6, color }: Props) {
	const hub = useContext(TelemetryHubContext);
	const now = useNow(60_000);
	const list = useSensor(hub, LIST);
	const state = useSensor(hub, 'agenda.parse');
	const link = useSensor(hub, 'agenda.status');
	const events = parseAgendaList(list.value?.kind === 'json' ? list.value.value : null);
	const { warnings, pending } = parseAgendaFeedback(
		state.value?.kind === 'json' ? state.value.value : null
	);

	const upcoming = upcomingEvents(events, now, Number.MAX_SAFE_INTEGER);
	const vis = upcoming.slice(0, Math.max(0, maxRows));
	const more = upcoming.length - vis.length;
	const vars = color ? ({ '--ag-accent': color } as CSSProperties) : undefined;

	return (
		<div className="agenda np-agenda" style={vars}>
			{title && (
				<div className="ag-head">
					<span className="ag-title">{title}</span>
				</div>
			)}
			{vis.length === 0 ? (
				<div className="ag-empty" data-part="empty">
					{pending
						? 'Reading calendar…'
						: warnings.length
							? 'Calendar unavailable'
							: feedNotice(list.value ? 'connected' : textOf(link), {
									setup: 'Add your calendar in Plugins → Agenda.',
									empty: 'No upcoming events'
								})}
				</div>
			) : (
				<ol className="ag-list" aria-label="Upcoming events" tabIndex={0}>
					{vis.map((e, i) => {
						const day = formatEventWhen(e.start, true, now);
						const previous = vis[i - 1];
						const newDay = !previous || day !== formatEventWhen(previous.start, true, now);
						return (
							<li className="ag-row" key={`${e.start}-${e.summary}-${i}`}>
								{newDay && <div className="ag-day">{day}</div>}
								<div className="ag-event">
									<time className="ag-when" dateTime={e.start}>
										{e.allDay ? 'All day' : formatEventWhen(e.start, false, now).slice(-5)}
									</time>
									<div className="ag-details">
										<div className="ag-summary" title={e.summary}>
											{e.summary}
										</div>
										{e.location && (
											<div className="ag-location" title={e.location}>
												{e.location}
											</div>
										)}
									</div>
								</div>
							</li>
						);
					})}
				</ol>
			)}
			{warnings.length > 0 && (
				<div className="ag-status" role="status">
					{warnings.join(' ')}
				</div>
			)}
			{more > 0 && (
				<div className="ag-more">
					+{more} more {more === 1 ? 'event' : 'events'}
				</div>
			)}
		</div>
	);
}
