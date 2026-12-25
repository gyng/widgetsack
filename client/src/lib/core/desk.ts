// Where the screens stand beside each other in Studio. As on the desk, but with a gap between them, and
// each at the size its widgets are laid out in: on Windows that is not its size on the desk.
import type { Rect } from './layout';

export type Screen = { key: string; w: number; h: number; desk: Rect };
type Point = { x: number; y: number };

const BESIDE = 48;
/** More between two screens above each other: the list above the lower one goes there. */
const ABOVE = 220;

const middle = ({ x, y, w, h }: Rect): Point => ({ x: x + w / 2, y: y + h / 2 });
/** How far apart two spans are; less than zero where they overlap. */
const apart = (a: number, b: number, size: number, other: number) =>
	Math.max(b - (a + size), a - (b + other));
const overlaps = (a: Rect, b: Rect) =>
	apart(a.x, b.x, a.w, b.w) < 0 && apart(a.y, b.y, a.h, b.h) < 0;

/** The top left corner of every screen. The first one is at 0, 0. */
export function arrangeScreens(screens: readonly Screen[]): Map<string, Point> {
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
			placed.push({ screen, at: { x: 0, y: 0, w: screen.w, h: screen.h } });
			continue;
		}
		const { screen, other, across } = pairs.reduce((best, pair) =>
			pair.far < best.far ? pair : best
		);
		left.splice(left.indexOf(screen), 1);
		const { desk } = screen;
		const near = other.screen.desk;
		const { w, h } = screen;
		// How far it is shifted along the other's side, in the size of whichever sticks out.
		const along = (d: number) =>
			d < 0
				? d * (across ? h / desk.h : w / desk.w)
				: d * (across ? other.at.h / near.h : other.at.w / near.w);
		const after = across ? middle(desk).x >= middle(near).x : middle(desk).y >= middle(near).y;
		const at: Rect = across
			? {
					x: after ? other.at.x + other.at.w + BESIDE : other.at.x - w - BESIDE,
					y: other.at.y + along(desk.y - near.y),
					w,
					h
				}
			: {
					x: other.at.x + along(desk.x - near.x),
					y: after ? other.at.y + other.at.h + ABOVE : other.at.y - h - ABOVE,
					w,
					h
				};
		// Screens of different scales can end up over each other: further out until it is clear.
		for (let hit; (hit = placed.find((p) => overlaps(p.at, at)));) {
			if (across) at.x = after ? hit.at.x + hit.at.w + BESIDE : hit.at.x - w - BESIDE;
			else at.y = after ? hit.at.y + hit.at.h + ABOVE : hit.at.y - h - ABOVE;
		}
		placed.push({ screen, at });
	}
	return new Map(
		placed.map(({ screen, at }) => [screen.key, { x: Math.round(at.x), y: Math.round(at.y) }])
	);
}
