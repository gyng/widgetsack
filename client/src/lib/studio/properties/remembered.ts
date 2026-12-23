// Which sections of the properties column are open. Kept between sessions; without storage it still
// lasts as long as the window.
const KEY = 'widgetsack.studio.sections';
let memory: Record<string, boolean> = {};

function read(): Record<string, boolean> {
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		return saved && typeof saved === 'object' ? (saved as Record<string, boolean>) : {};
	} catch {
		return memory;
	}
}

export const isOpen = (id: string, fallback = false): boolean => {
	const saved = read()[id];
	return typeof saved === 'boolean' ? saved : fallback;
};

export function rememberOpen(id: string, open: boolean): void {
	memory = { ...read(), [id]: open };
	try {
		localStorage.setItem(KEY, JSON.stringify(memory));
	} catch {
		// Storage is unavailable: `memory` holds the choice for this session.
	}
}
