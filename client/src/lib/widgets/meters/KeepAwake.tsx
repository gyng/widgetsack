// Keep awake meter (presentational, props-only): one switch with its name and state. The wiring is in the
// sibling KeepAwakeHost. Styled in KeepAwake.css via --np-* / --ka-* tokens.
import type { CSSProperties } from 'react';
import Icon from '../Icon';
import './KeepAwake.css';

type Props = {
	label?: string;
	on?: boolean;
	/** "Off", "On", "Until 15:30". */
	state?: string;
	color?: string;
	onToggle?: () => void;
};

export default function KeepAwake({
	label = 'Keep awake',
	on = false,
	state = 'Off',
	color,
	onToggle
}: Props) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={on}
			aria-label={`${label}: ${state}`}
			className="np-keepawake"
			style={color ? ({ '--ka-accent': color } as CSSProperties) : undefined}
			data-on={on || undefined}
			onClick={onToggle}
		>
			<Icon name="cup" />
			<span className="ka-label" data-part="label">
				{label}
			</span>
			<span className="ka-state" data-part="value">
				{state}
			</span>
		</button>
	);
}
