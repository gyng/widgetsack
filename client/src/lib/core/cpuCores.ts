// Turns per-thread CPU histories into per-core ones, using the map the backend sends (`cpu.cores.map`:
// the physical core of each thread).

/** One history per physical core: the average of its threads, lined up at the newest sample. */
export function coreHistories(threads: number[][], map: readonly number[] | null): number[][] {
	if (!map || map.length !== threads.length) return threads;
	const cores = new Map<number, number[][]>();
	threads.forEach((history, i) => cores.set(map[i], [...(cores.get(map[i]) ?? []), history]));
	return [...cores.values()].map((group) => {
		const length = Math.min(...group.map((history) => history.length));
		return Array.from(
			{ length },
			(_, i) =>
				group.reduce((sum, history) => sum + history[history.length - length + i], 0) / group.length
		);
	});
}
