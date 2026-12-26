// The time in several places at once. Reads the shared clock, like Clock.
import { useNow } from '../useNow';
import { formatClock } from '../../core/format';
import { worldTimes } from '../../core/timeZones';
import './WorldClock.css';
import SetupLink from './SetupLink';

type Props = { places?: string; format?: string; showOffset?: boolean };

export default function WorldClock({ places = '', format = 'HH:mm', showOffset = true }: Props) {
	const now = new Date(useNow(1000));
	const rows = worldTimes(places, now);
	if (!rows.length)
		return (
			<div className="worldclock np-worldclock">
				<SetupLink>Choose cities</SetupLink>
			</div>
		);
	return (
		<ul className="worldclock np-worldclock">
			{rows.map(({ name, zone, day, ahead }, i) => (
				<li key={i} data-unknown={!zone || undefined}>
					<span className="wc-place" data-part="label" title={zone ?? undefined}>
						{name}
					</span>
					{zone && showOffset && (
						<span className="wc-note">{[day, ahead].filter(Boolean).join(', ')}</span>
					)}
					<span className="wc-time" data-part="value">
						{zone ? formatClock(now, format, 'auto', zone) : 'Unknown place'}
					</span>
				</li>
			))}
		</ul>
	);
}
