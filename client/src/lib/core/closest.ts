// "Did you mean …?" for names an agent or a person typed. Pure.
function distance(a: string, b: string): number {
	let row = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i++) {
		const next = [i];
		for (let j = 1; j <= b.length; j++)
			next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
		row = next;
	}
	return row[b.length];
}

/** Whether `short` leaves letters out of `full`, as pct does of percent. */
const abbreviates = (short: string, full: string): boolean => {
	let at = 0;
	for (const letter of full) if (letter === short[at]) at++;
	return at === short.length;
};

/** Up to `limit` names that look like `name`, best first. */
export function closest(name: string, names: Iterable<string>, limit = 3): string[] {
	const wanted = name.toLowerCase();
	return [...names]
		.map((candidate) => {
			const other = candidate.toLowerCase();
			const related =
				wanted.length > 2 &&
				(other.includes(wanted) || wanted.includes(other) || abbreviates(wanted, other));
			return { candidate, score: distance(wanted, other) - (related ? 100 : 0), related };
		})
		.filter(({ score, related }) => related || score <= Math.max(2, wanted.length / 3))
		.sort((a, b) => a.score - b.score)
		.slice(0, limit)
		.map(({ candidate }) => candidate);
}

/** ` Did you mean "x"?`, or nothing when no name is close. */
export function didYouMean(name: string, names: Iterable<string>): string {
	const found = closest(name, names);
	return found.length ? ` Did you mean ${found.map((n) => `"${n}"`).join(' or ')}?` : '';
}
