// Items that widgets put in the tray menu (on a Mac, the menu bar icon's right-click menu). A widget adds
// one with `useTrayItem`; the desktop overlay sends them to the backend and hears the clicks.

/** Mirrors `TrayItem` in widgetsack/src/tray_items.rs. */
export type TrayItem = {
	/** Starting with "app:" it stands for all widgets of a kind, and is listed once. */
	id: string;
	label: string;
	/** A switch says whether it is on. A plain item leaves it out. */
	checked?: boolean;
};

export type TrayRegistry = {
	/** Add or change the item that `owner` has. Returns its removal. */
	add(owner: string, item: TrayItem, onSelect: () => void): () => void;
	/** Send every change of the list, starting with the present one. Returns the way to stop. */
	connect(send: (items: TrayItem[]) => void): () => void;
	select(id: string): void;
};

export function createTrayRegistry(): TrayRegistry {
	const entries = new Map<string, { item: TrayItem; onSelect: () => void }>();
	let send: ((items: TrayItem[]) => void) | null = null;
	let sent = '';
	let queued = false;

	const flush = () => {
		queued = false;
		if (!send) return;
		const seen = new Set<string>();
		const items = [...entries.values()].flatMap(({ item }) =>
			seen.has(item.id) ? [] : (seen.add(item.id), [item])
		);
		const json = JSON.stringify(items);
		if (json === sent) return;
		sent = json;
		send(items);
	};
	// A changed item is removed and added again: wait for both, and for the other widgets.
	const changed = () => {
		if (queued) return;
		queued = true;
		queueMicrotask(flush);
	};

	return {
		add(owner, item, onSelect) {
			const entry = { item, onSelect };
			entries.set(owner, entry);
			changed();
			return () => {
				if (entries.get(owner) !== entry) return;
				entries.delete(owner);
				changed();
			};
		},
		connect(to) {
			send = to;
			sent = '';
			flush();
			return () => {
				if (send === to) send = null;
			};
		},
		select(id) {
			for (const { item, onSelect } of entries.values()) {
				if (item.id === id) return onSelect();
			}
		}
	};
}
