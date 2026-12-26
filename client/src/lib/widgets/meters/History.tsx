import type { SensorState } from '../../core/telemetry';
import { historyLineName, historyScale, historySummary, historyWindow } from '../../core/dashboard';
import Sparkline from './Sparkline';
import './Dashboard.css';
const COLORS = [
	'var(--np-accent, #77c4d3)',
	'#ffbc77',
	'#c5a3ff',
	'#9bd385',
	'#f68bbf',
	'#79a8ff',
	'#e5d46f',
	'#ee8272'
];
/** One decimal at most: 100, not 100.0. */
const round = (n: number): number => Math.round(n * 10) / 10;

const parts = new WeakMap<number[], { count: number; part: number[] }>();
/** The same array until a sample arrives, which is what makes a line move on. */
function shownPart(history: number[], count: number): number[] {
	const known = parts.get(history);
	if (known?.count === count) return known.part;
	const part = history.slice(-count).filter(Number.isFinite);
	parts.set(history, { count, part });
	return part;
}

export default function History({
	sensors = {},
	label = 'History',
	seconds = 60,
	fixedScale = false,
	min = 0,
	max = 100,
	threshold = 80,
	showThreshold = false,
	showStats = true,
	smooth = false
}: {
	sensors?: Record<string, SensorState>;
	label?: string;
	seconds?: number;
	fixedScale?: boolean;
	min?: number;
	max?: number;
	threshold?: number;
	showThreshold?: boolean;
	showStats?: boolean;
	smooth?: boolean;
}) {
	const sampleCount = historyWindow(seconds);
	const lines = Object.entries(sensors).map(([id, s]) => ({
		id,
		history: shownPart(s.history, sampleCount)
	}));
	const [lo, hi] = historyScale(
		lines.map((l) => l.history),
		fixedScale ? min : null,
		fixedScale ? max : null
	);
	const band = Math.max(0, Math.min(100, (100 * (hi - threshold)) / (hi - lo)));
	return (
		<section className="np-dashboard" aria-label={label}>
			<header>
				{label} · {round(lo)}–{round(hi)}
			</header>
			<div className="history-plot">
				{showThreshold && (
					<div
						className="history-band"
						style={{ top: 0, height: `${band}%` }}
						title={`Threshold ${threshold}`}
					/>
				)}
				{lines.map((l, i) => (
					<div className="history-line" key={l.id}>
						<Sparkline
							history={l.history}
							min={lo}
							max={hi}
							seconds={sampleCount}
							fill={false}
							smooth={smooth}
							color={COLORS[i % COLORS.length]}
						/>
					</div>
				))}
			</div>
			{/* One line needs no key: the title says what it is. */}
			<div className="history-legend" hidden={lines.length === 1 && !showStats}>
				{lines.map((l, i) => {
					const stats = historySummary(l.history);
					return (
						<span key={l.id}>
							<i style={{ background: COLORS[i % COLORS.length] }} />
							{historyLineName(l.id)}
							{showStats && stats
								? ` · min ${stats.min.toFixed(1)} / avg ${stats.average.toFixed(1)} / max ${stats.max.toFixed(1)}`
								: ''}
						</span>
					);
				})}
			</div>
		</section>
	);
}
