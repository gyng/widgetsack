// Which picture a slideshow shows. It follows from the time, so the same slideshow on two monitors, or
// after a restart, is at the same picture.

const PICTURE = /\.(png|jpe?g|webp|gif|avif|bmp|svg)$/i;

/** The pictures among the files of the wallpapers folder, which can also hold videos. */
export const pictures = (files: string[]): string[] => files.filter((name) => PICTURE.test(name));

/** How long each picture stays, in ms. */
export const slideMs = (seconds: unknown): number =>
	Math.max(3, Math.min(86_400, Number(seconds) || 30)) * 1000;

/** The order of one round of `count` pictures, other for each round. */
function shuffled(count: number, round: number): number[] {
	const order = Array.from({ length: count }, (_, i) => i);
	let seed = Math.imul(round + 1, 2_654_435_761);
	for (let i = count - 1; i > 0; i--) {
		seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
		// The low bits of such a number hardly change.
		const other = (seed >>> 16) % (i + 1);
		[order[i], order[other]] = [order[other], order[i]];
	}
	return order;
}

export function pictureAt(names: string[], now: number, every: number, shuffle: boolean): string {
	if (names.length === 0) return '';
	const turn = Math.floor(now / every);
	const place = turn % names.length;
	return names[shuffle ? shuffled(names.length, Math.floor(turn / names.length))[place] : place];
}
