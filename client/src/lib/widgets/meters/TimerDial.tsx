import { useRef, useState, type PointerEvent, type CSSProperties } from 'react';
import { dialMinutes } from '../../core/timerDial';
import { formatDuration } from '../../core/timer';
import './TimerDial.css';

export default function TimerDial({
	seconds,
	running,
	done,
	label,
	color,
	disabled,
	onSet,
	onToggle
}: {
	seconds: number;
	running: boolean;
	done: boolean;
	label: string;
	color?: string;
	disabled: boolean;
	onSet: (seconds: number) => void;
	onToggle: () => void;
}) {
	const drag = useRef<{ id: number; minutes: number } | null>(null);
	const [preview, setPreview] = useState<number | null>(null);
	const minutes = preview ?? Math.min(60, seconds / 60);
	const angle = minutes * 5 - 150;
	const point = (event: PointerEvent<HTMLDivElement>, previous?: number) => {
		const rect = event.currentTarget.getBoundingClientRect();
		const x = event.clientX - rect.x - rect.width / 2;
		const y = event.clientY - rect.y - rect.height / 2;
		if (Math.hypot(x, y) < Math.min(rect.width, rect.height) * 0.15)
			return previous ?? Math.round(minutes);
		return dialMinutes(x, y, previous);
	};
	const cancel = () => {
		drag.current = null;
		setPreview(null);
	};
	return (
		<div
			className="timer np-timer timer-dial"
			style={color ? ({ '--dial-accent': color } as CSSProperties) : undefined}
		>
			{label && <span className="timer-label">{label}</span>}
			<div
				className="dial-face"
				role="slider"
				aria-label="Timer duration"
				aria-valuemin={0}
				aria-valuemax={60}
				aria-valuenow={Math.round(minutes)}
				aria-valuetext={`${formatDuration(Math.ceil(minutes * 60), 'mm:ss')} remaining`}
				aria-disabled={disabled}
				tabIndex={disabled ? -1 : 0}
				onPointerDown={(event) => {
					if (disabled || event.button !== 0 || drag.current) return;
					event.preventDefault();
					event.stopPropagation();
					const value = (event.target as Element).closest('[data-knob]')
						? Math.round(minutes)
						: point(event);
					drag.current = { id: event.pointerId, minutes: value };
					setPreview(value);
					event.currentTarget.setPointerCapture(event.pointerId);
				}}
				onPointerMove={(event) => {
					if (!drag.current || drag.current.id !== event.pointerId) return;
					const value = point(event, drag.current.minutes);
					drag.current.minutes = value;
					setPreview(value);
				}}
				onPointerUp={(event) => {
					if (disabled) {
						cancel();
						return;
					}
					if (!drag.current || drag.current.id !== event.pointerId) return;
					const value = drag.current.minutes;
					cancel();
					event.currentTarget.releasePointerCapture(event.pointerId);
					onSet(value * 60);
				}}
				onPointerCancel={cancel}
				onLostPointerCapture={cancel}
				onKeyDown={(event) => {
					if (disabled) return;
					const steps: Record<string, number> = {
						ArrowUp: 1,
						ArrowRight: 1,
						ArrowDown: -1,
						ArrowLeft: -1,
						PageUp: 5,
						PageDown: -5
					};
					let value: number;
					if (event.key === 'Home') value = 0;
					else if (event.key === 'End') value = 60;
					else if (steps[event.key] !== undefined)
						value = Math.max(0, Math.min(60, Math.round(minutes) + steps[event.key]));
					else return;
					event.preventDefault();
					onSet(value * 60);
				}}
			>
				<svg viewBox="0 0 200 200" aria-hidden="true">
					{/* The ring opens at the bottom: 300° for 60 minutes, starting 150° before the top. */}
					<g transform="rotate(120 100 100)">
						<circle cx="100" cy="100" r="92" pathLength="360" className="dial-track" />
						<circle
							cx="100"
							cy="100"
							r="92"
							pathLength="360"
							className="dial-left"
							strokeDasharray={`${minutes * 5} 360`}
						/>
					</g>
					{Array.from({ length: 61 }, (_, i) => (
						<line
							key={i}
							x1="100"
							y1="18"
							x2="100"
							y2={i % 5 === 0 ? 26 : 21}
							transform={`rotate(${i * 5 - 150} 100 100)`}
							className={i % 5 === 0 ? 'dial-tick major' : 'dial-tick'}
						/>
					))}
					<g data-knob transform={`rotate(${angle} 100 100)`}>
						<circle cx="100" cy="18" r="16" className="dial-hit" />
						<line x1="100" y1="2" x2="100" y2="34" className="dial-grip" />
					</g>
					<text x="100" y="100" className="timer-time" data-part="value">
						{formatDuration(Math.ceil(minutes * 60), 'mm:ss')}
					</text>
				</svg>
			</div>
			<span className="dial-hint">
				{preview !== null
					? 'Release to start'
					: done
						? 'Time’s up'
						: running
							? 'Counting down'
							: 'Drag to set · 60 min max'}
			</span>
			<div className="timer-controls">
				<button
					className="timer-btn"
					aria-label={running ? 'Pause' : 'Start'}
					disabled={disabled || seconds === 0}
					onClick={onToggle}
				>
					{running ? 'Pause' : 'Start'}
				</button>
				<button
					className="timer-btn"
					aria-label="Reset"
					disabled={disabled}
					onClick={() => onSet(0)}
				>
					Reset
				</button>
			</div>
		</div>
	);
}
