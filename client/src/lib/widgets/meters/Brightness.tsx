import Icon from '../Icon';
// Monitor brightness (presentational): a slider with its value, in the look of the Volume widget.
import type { CSSProperties } from 'react';
import './Volume.css';

type Props = {
	/** 0-100. Null: not known (yet). */
	level: number | null;
	/** Said instead of the slider. */
	notice?: string;
	label?: string;
	color?: string;
	onSet: (level: number) => void;
};

export default function Brightness({ level, notice, label, color, onSet }: Props) {
	const vars = color ? ({ '--vol-accent': color } as CSSProperties) : undefined;
	return (
		<div className="volume np-brightness" style={vars}>
			<span className="vol-icon" data-part="icon">
				<Icon name="sun" />
			</span>
			{label && (
				<span className="vol-label" data-part="label">
					{label}
				</span>
			)}
			{notice ? (
				<span className="vol-notice" data-part="notice">
					{notice}
				</span>
			) : (
				<>
					<input
						className="vol-slider"
						type="range"
						min={0}
						max={100}
						value={level ?? 0}
						disabled={level === null}
						onChange={(e) => onSet(Number(e.currentTarget.value))}
						aria-label={label ? `Brightness of ${label}` : 'Brightness'}
						style={{ '--vol-fill': `${level ?? 0}%` } as CSSProperties}
					/>
					<span className="vol-pct" data-part="value">
						{level === null ? '—' : `${level}%`}
					</span>
				</>
			)}
		</div>
	);
}
