// Monitor Switch meter (presentational, props-only). Renders a title (+ optional resolution/refresh
// stats) and one clickable row per selectable input source, marking the active one. The wiring (list
// monitors, read current input, switch via DDC/CI) lives in the sibling MonitorSwitchHost; this just
// renders rows and calls `onPick`. BARE DOM; styled in MonitorSwitch.css via --np-* / --ms-* tokens.
import type { CSSProperties } from 'react';
import type { MonitorInputRow } from '../../core/monitorInputs';
import './MonitorSwitch.css';

type Props = {
	title: string;
	rows: MonitorInputRow[];
	stats?: string;
	showStats?: boolean;
	busyValue?: number | null;
	// The configured monitor isn't present (unplugged / switched away / wrong id) — show a hint
	// instead of buttons that would target nothing.
	missing?: boolean;
	loading?: boolean;
	refreshing?: boolean;
	unavailable?: boolean;
	// Compact list (small rows) instead of the default large touch buttons.
	compact?: boolean;
	onPick: (value: number) => void;
	color?: string;
};

export default function MonitorSwitch({
	title,
	rows,
	stats,
	showStats,
	busyValue,
	missing,
	loading,
	refreshing,
	unavailable,
	compact,
	onPick,
	color
}: Props) {
	const vars = color ? ({ '--ms-accent': color } as CSSProperties) : undefined;

	return (
		<div
			className="monitorswitch np-monitorswitch"
			data-compact={compact || undefined}
			aria-busy={loading || refreshing || busyValue != null}
			style={vars}
		>
			<div className="ms-head">
				<span className="ms-title" title={title}>
					{title}
				</span>
				{showStats && stats ? <span className="ms-stats">{stats}</span> : null}
				<span
					className="ms-refresh"
					data-loading={loading || refreshing || undefined}
					role="status"
					aria-label="Refreshing monitor inputs"
					aria-hidden={!loading && !refreshing}
				/>
			</div>
			{loading && rows.length === 0 ? (
				<div className="ms-empty" data-part="empty">
					Loading inputs…
				</div>
			) : missing ? (
				<div className="ms-empty" data-part="empty">
					Monitor not found. Choose another in this widget’s settings.
				</div>
			) : unavailable ? (
				<div className="ms-empty" data-part="empty">
					This monitor doesn’t support input switching (DDC/CI may be off in its menu)
				</div>
			) : rows.length === 0 ? (
				<div className="ms-empty" data-part="empty">
					No inputs found
				</div>
			) : (
				<div className="ms-list">
					{rows.map((r) => (
						<button
							type="button"
							key={r.value}
							className="ms-row"
							data-active={r.active || undefined}
							data-busy={busyValue === r.value || undefined}
							aria-pressed={r.active}
							aria-busy={busyValue === r.value || undefined}
							disabled={loading || busyValue != null}
							onClick={() => onPick(r.value)}
						>
							<span className="ms-name" title={r.label}>
								{r.label}
							</span>
						</button>
					))}
				</div>
			)}
		</div>
	);
}
