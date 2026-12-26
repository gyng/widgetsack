import Icon from '../Icon';
// Sun & Moon meter. Sunrise/sunset come from the weather source (the meta binds weather.sun.{rise,set}
// via a sensors map — props-only), while the moon phase is computed from the wall clock here on a slow
// tick (it needs no backend). So it's a hybrid like Calendar: props for the sun, a self-tick for the
// moon. BARE DOM; styled in SunMoon.css via --np-* tokens.
import { type CSSProperties } from 'react';
import type { SensorState } from '../../core/telemetry';
import { moonInfo, moonPhase, sunTime } from '../../core/moon';
import { useNow } from '../useNow';
import { feedNotice } from '../../core/feedNotice';
import { weatherSetup } from '../../core/weatherPlace';
import './SunMoon.css';

type Props = {
	sensors?: Record<string, SensorState>;
	showSun?: boolean;
	showMoon?: boolean;
	color?: string;
	place?: string;
};

const textOf = (s?: SensorState): string | null =>
	s?.value && s.value.kind === 'text' ? s.value.value : null;

export default function SunMoon({
	sensors = {},
	showSun = true,
	showMoon = true,
	color,
	place
}: Props) {
	// The moon phase moves slowly — the shared minute clock keeps it current without churn.
	const now = useNow(60_000);

	const rise = sunTime(textOf(sensors.rise));
	const set = sunTime(textOf(sensors.set));
	const notice = feedNotice(textOf(sensors.status), {
		setup: weatherSetup(place),
		empty: 'No sunrise or sunset today'
	});
	const moon = moonInfo(moonPhase(now));
	const vars = color ? ({ '--sm-accent': color } as CSSProperties) : undefined;

	return (
		<div className="sunmoon np-sunmoon" style={vars}>
			{showSun && (
				<div className="sm-sun" data-part="sun">
					<span className="sm-row">
						<span className="sm-ico" role="img" aria-label="sunrise">
							<Icon name="sunrise" />
						</span>
						<span className="sm-time">{rise ?? (set ? '—' : notice)}</span>
					</span>
					{(rise || set) && (
						<span className="sm-row">
							<span className="sm-ico" role="img" aria-label="sunset">
								<Icon name="sunset" />
							</span>
							<span className="sm-time">{set ?? '—'}</span>
						</span>
					)}
				</div>
			)}
			{showMoon && (
				<div className="sm-moon" data-part="moon">
					<span className="sm-moon-ico" role="img" aria-label={moon.name}>
						<Icon name={moon.icon} />
					</span>
					<span className="sm-moon-body">
						<span className="sm-moon-name">{moon.name}</span>
						<span className="sm-moon-illum">{Math.round(moon.illumination * 100)}% lit</span>
					</span>
				</div>
			)}
		</div>
	);
}
