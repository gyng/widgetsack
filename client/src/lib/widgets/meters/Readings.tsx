// Rows of readings (presentational, props-only): WidgetHost resolves the sensors and formulas the
// meta declares. The class names are System monitor's as well, so CSS written for one fits the other.
import type { CSSProperties } from 'react';
import {
	drawsCores,
	readingColumns,
	readingGap,
	readingLabel,
	readingLevel,
	readingNumber,
	readingRange,
	readingRows,
	readingsAcross,
	readingText,
	type ReadingValues
} from '../../core/readings';
import { CHART_HEIGHT } from '../../core/systemMeta';
import Bar from './Bar';
import Cpu from './Cpu';
import Sparkline from './Sparkline';
import './SystemMonitor.css';
import './Readings.css';

const LEVEL_COLOR = {
	warn: 'var(--np-warn, #e2a03f)',
	alert: 'var(--np-danger, #e5484d)'
};

export default function Readings({
	rows: value,
	across,
	sensors = {},
	formulas = {},
	smooth,
	seconds,
	cols
}: ReadingValues & {
	rows?: unknown;
	across?: number;
	smooth?: boolean;
	seconds?: number;
	cols?: number;
}) {
	const rows = readingRows(value);
	if (!rows.length)
		return (
			<div className="np-readings np-system" data-part="empty">
				—
			</div>
		);
	const columns = readingColumns(rows);
	const perLine = readingsAcross(across);
	const style = {
		'--system-gap': `${readingGap(rows)}px`,
		'--readings-label': `${columns.label}em`,
		'--readings-value': `${columns.value}em`,
		'--readings-across': perLine
	} as CSSProperties;
	return (
		<div className="np-readings np-system" data-across={perLine > 1 || undefined} style={style}>
			{rows.map((row) => {
				if (drawsCores(row))
					return (
						<div key={row.id} className="np-system-part" data-part={row.id} data-show={row.show}>
							<div className="np-system-cores">
								<Cpu
									mode="cores"
									per={row.show === 'cores' ? 'core' : 'thread'}
									cols={cols}
									seconds={seconds}
									smooth={smooth}
									color={row.color}
									lineWidth={1}
									rowHeight={CHART_HEIGHT}
								/>
							</div>
						</div>
					);
				const state = sensors[row.id];
				const reading = row.formula ? formulas[row.id] : state?.value;
				const number = readingNumber(reading);
				const level = readingLevel(row, number);
				const color = level ? LEVEL_COLOR[level] : row.color;
				const { min, max } = readingRange(row, state?.history);
				return (
					<div
						key={row.id}
						className="np-system-part"
						data-part={row.id}
						data-show={row.show}
						data-level={level}
					>
						<div className="np-system-row">
							<span className="np-system-label" data-part="label">
								{readingLabel(row)}
							</span>
							<span
								className="np-system-value"
								data-part="value"
								style={level && { color: LEVEL_COLOR[level] }}
							>
								{readingText(row, reading)}
							</span>
							{row.show !== 'number' && (
								<div className="np-system-chart">
									{row.show === 'graph' ? (
										<Sparkline
											history={state?.history}
											min={min}
											max={max}
											fill={false}
											seconds={seconds}
											smooth={smooth}
											color={color}
										/>
									) : (
										<Bar value={number} min={Number(min)} max={Number(max)} color={color} />
									)}
								</div>
							)}
						</div>
					</div>
				);
			})}
		</div>
	);
}
