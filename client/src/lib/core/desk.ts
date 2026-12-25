// Where the screens stand beside each other in Studio: as on the desk, in its sizes, but with a gap
// between them. Widgets are laid out in another size on a scaled screen, so each comes with its scale.
import type { Rect } from './layout';

export type Screen = { key: string; w: number; h: number; desk: Rect };
type Point = { x: number; y: number };
/** Its top left corner, and how large a layout px of it is on the desk. */
export type Stand = Point & { scale: number };

const BESIDE = 48;
/** More between two screens above each other: the list above the lower one goes there. */
const ABOVE = 220;
/** ...and this part of the height of the desk, as the more there is of it, the smaller it is shown. */
const ABOVE_PART = 0.08;

const middle = ({ x, y, w, h }: Rect): Point => ({ x: x + w / 2, y: y + h / 2 });
/** How far apart two spans are; less than zero where they overlap. */
const apart = (a: number, b: number, size: number, other: number) =>
	Math.max(b - (a + size), a - (b + other));
const overlaps = (a: Rect, b: Rect) =>
	apart(a.x, b.x, a.w, b.w) < 0 && apart(a.y, b.y, a.h, b.h) < 0;

/** Where every screen stands. The first one is at 0, 0. */
export function arrangeScreens(screens: readonly Screen[]): Map<string, Stand> {
	const tops = screens.map(({ desk }) => desk.y);
	const feet = screens.map(({ desk }) => desk.y + desk.h);
	const above = Math.max(ABOVE, (Math.max(...feet) - Math.min(...tops)) * ABOVE_PART);
	const placed: { screen: Screen; at: Rect }[] = [];
	const left = [...screens];
	while (left.length) {
		// The one closest to what is placed goes next, beside what it is closest to.
		const pairs = left.flatMap((screen) =>
			placed.map((other) => {
				const a = screen.desk;
				const b = other.screen.desk;
				const dx = apart(a.x, b.x, a.w, b.w);
				const dy = apart(a.y, b.y, a.h, b.h);
				return { screen, other, across: dx >= dy, far: Math.max(dx, dy) * 1e4 + Math.min(dx, dy) };
			})
		);
		if (!pairs.length) {
			const screen = left.shift()!;
			placed.push({ screen, at: { ...screen.desk, x: 0, y: 0 } });
			continue;
		}
		const { screen, other, across } = pairs.reduce((best, pair) =>
			pair.far < best.far ? pair : best
		);
		left.splice(left.indexOf(screen), 1);
		const { desk } = screen;
		const near = other.screen.desk;
		const { w, h } = desk;
		const after = across ? middle(desk).x >= middle(near).x : middle(desk).y >= middle(near).y;
		const at: Rect = across
			? {
					x: after ? other.at.x + other.at.w + BESIDE : other.at.x - w - BESIDE,
					y: other.at.y + desk.y - near.y,
					w,
					h
				}
			: {
					x: other.at.x + desk.x - near.x,
					y: after ? other.at.y + other.at.h + above : other.at.y - h - above,
					w,
					h
				};
		// The gaps can push one over another: further out until it is clear.
		for (let hit; (hit = placed.find((p) => overlaps(p.at, at)));) {
			if (across) at.x = after ? hit.at.x + hit.at.w + BESIDE : hit.at.x - w - BESIDE;
			else at.y = after ? hit.at.y + hit.at.h + above : hit.at.y - h - above;
		}
		placed.push({ screen, at });
	}
	return new Map(
		placed.map(({ screen, at }) => [
			screen.key,
			{ x: Math.round(at.x), y: Math.round(at.y), scale: at.w / screen.w }
		])
	);
}
