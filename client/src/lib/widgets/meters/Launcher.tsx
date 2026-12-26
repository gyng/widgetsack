// App Launcher (presentational): icons that open something when pressed. Which icon belongs to a target
// comes from LauncherHost. Bare DOM; styled via --np-* tokens.
import type { CSSProperties } from 'react';
import { itemLetter, itemName, type LauncherItem } from '../../core/launcher';
import { OPEN } from '../../core/macro';
import type { ControlEvent } from '../meterProps';
import './Launcher.css';
import SetupLink from './SetupLink';

type Props = {
	items: LauncherItem[];
	/** By target. Null: it has none. Missing: not known yet. */
	icons: Readonly<Record<string, string | null>>;
	size?: number;
	labels?: boolean;
	/** Icons per row; 0 = as many as fit. */
	cols?: number;
	onControl?: (e: ControlEvent) => void;
};

export default function Launcher({
	items,
	icons,
	size = 48,
	labels = true,
	cols = 0,
	onControl
}: Props) {
	if (!items.length)
		return (
			<div className="np-launcher-empty" data-part="empty">
				<SetupLink>Choose apps</SetupLink>
			</div>
		);
	const per = Math.round(cols);
	const look = {
		'--launcher-icon': `${Math.max(16, size)}px`,
		'--launcher-cols': per > 0 ? `repeat(${per}, minmax(0, 1fr))` : undefined
	} as CSSProperties;
	return (
		<div className="np-launcher" data-labels={labels || undefined} style={look}>
			{items.map((item) => {
				const name = itemName(item);
				const icon = icons[item.target];
				return (
					<button
						key={item.id}
						type="button"
						className="np-launcher-item"
						data-part="item"
						aria-label={`Open ${name}`}
						title={labels ? undefined : name}
						disabled={!item.target.trim()}
						onClick={() =>
							onControl?.({ domain: OPEN, service: 'target', data: { target: item.target } })
						}
					>
						{icon ? (
							<img className="np-launcher-icon" src={icon} alt="" draggable={false} />
						) : (
							<span
								className="np-launcher-icon np-launcher-letter"
								data-loading={icon === undefined || undefined}
								aria-hidden="true"
							>
								{itemLetter(name)}
							</span>
						)}
						{labels && (
							<span className="np-launcher-name" data-part="label">
								{name}
							</span>
						)}
					</button>
				);
			})}
		</div>
	);
}
