// System readings in one widget (presentational, props-only): WidgetHost resolves the `sensors` map the
// meta declares. The per-core charts are the Cpu meter, which finds the machine's cores itself.
import type { SensorState } from '../../core/telemetry';
import { CHART_HEIGHT, showsCores, systemRows } from '../../core/systemMeta';
import Bar from './Bar';
import Cpu from './Cpu';
import Sparkline from './Sparkline';
import './SystemMonitor.css';

type Props = {
	sensors?: Record<string, SensorState>;
	cpu?: string;
	graphs?: boolean;
	showSwap?: boolean;
	showGpu?: boolean;
	showVram?: boolean;
	smooth?: boolean;
	seconds?: number;
	cols?: number;
};

export default function SystemMonitor({ sensors = {}, ...config }: Props) {
	const { cpu, graphs = false, smooth, seconds, cols } = config;
	return (
		<div className="np-system" data-graphs={graphs}>
			{systemRows(config).map(({ key, label }) => {
				const state = sensors[key];
				const value = state?.value?.kind === 'scalar' ? state.value.value : null;
				return (
					<div key={key} className="np-system-part" data-part={key}>
						<div className="np-system-row">
							<span className="np-system-label" data-part="label">
								{label}
							</span>
							<span className="np-system-value" data-part="value">
								{value === null ? '—' : `${Math.round(value)}%`}
							</span>
							<div className="np-system-chart">
								{graphs ? (
									<Sparkline
										history={state?.history}
										min={0}
										max={100}
										fill={false}
										seconds={seconds}
										smooth={smooth}
									/>
								) : (
									<Bar value={value} />
								)}
							</div>
						</div>
						{key === 'cpu' && showsCores(config) && (
							<div className="np-system-cores">
								<Cpu
									mode="cores"
									per={cpu === 'per core' ? 'core' : 'thread'}
									cols={cols}
									seconds={seconds}
									smooth={smooth}
									lineWidth={1}
									rowHeight={CHART_HEIGHT}
								/>
							</div>
						)}
					</div>
				);
			})}
		</div>
	);
}
