// The light physics of dragging: a carried widget leans into its movement, its new neighbours make
// room, and what lands settles like a small spring. Pure numbers: no DOM, no clock.
import { findNode, type Drop } from './layoutEdit';
import { isContainer, type Container } from './layoutTree';

export type Lean = { angle: number; speed: number };

const MAX_LEAN = 3;
const STIFFNESS = 260;
const DAMPING = 20;

/** How far a widget leans at `velocity` screen px/s. A wide one leans less: its ends travel further. */
export function leanAt(velocity: number, width: number): number {
	const most = MAX_LEAN * Math.min(1, 200 / Math.max(width, 1));
	return most * Math.tanh(velocity / 900);
}

/** One step of the spring that pulls the lean to its target. `dt` in seconds. */
export function stepLean({ angle, speed }: Lean, target: number, dt: number): Lean {
	// A dropped frame must not make the spring overshoot wildly.
	const t = Math.min(dt, 1 / 30);
	const next = speed + ((target - angle) * STIFFNESS - speed * DAMPING) * t;
	return { angle: angle + next * t, speed: next };
}

export const atRest = ({ angle, speed }: Lean): boolean =>
	Math.abs(angle) < 0.02 && Math.abs(speed) < 0.2;

/** A spring that overshoots once, by about 3%, as a CSS easing. */
export const SPRING = (() => {
	const damping = 0.74;
	const rate = 9;
	const wave = rate * Math.sqrt(1 - damping ** 2);
	const at = (t: number) =>
		1 -
		Math.exp(-damping * rate * t) *
			(Math.cos(wave * t) + ((damping * rate) / wave) * Math.sin(wave * t));
	const points = Array.from({ length: 23 }, (_, i) => at((i + 1) / 24).toFixed(3));
	return `linear(0, ${points.join(', ')}, 1)`;
})();

/** How far each neighbour of a drop moves away from it, to open a gap of twice `room`. */
export function makeRoom(
	root: Container,
	drop: Drop | null,
	dragging: string,
	room: number
): Map<string, { x: number; y: number }> {
	const moves = new Map<string, { x: number; y: number }>();
	const parent =
		drop && !drop.merge && !drop.into && !drop.beside ? findNode(root, drop.parentId) : null;
	// A grid's cells are fixed: there is no gap to open.
	if (!drop || !parent || !isContainer(parent) || parent.kind === 'grid') return moves;
	parent.children
		.filter((child) => child.id !== dragging)
		.forEach((child, i) => {
			const by = i < drop.index ? -room : room;
			moves.set(child.id, parent.kind === 'col' ? { x: 0, y: by } : { x: by, y: 0 });
		});
	return moves;
}
