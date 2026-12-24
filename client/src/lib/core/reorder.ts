/** Move an item to `index` in the list as it is without that item. */
export const moveItem = <T extends { id: string }>(items: T[], id: string, index: number): T[] => {
	const item = items.find((other) => other.id === id);
	if (!item) return items;
	const rest = items.filter((other) => other !== item);
	const at = Math.max(0, Math.min(rest.length, index));
	return [...rest.slice(0, at), item, ...rest.slice(at)];
};
