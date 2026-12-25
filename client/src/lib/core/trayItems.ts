// Items that widgets put in the tray menu (on a Mac, the menu bar icon's right-click menu). A widget adds
// one with `useTrayItem`; the desktop overlay sends them to the backend and hears the clicks.

/** Mirrors `TrayItem` in widgetsack/src/tray_items.rs. */
export type TrayItem = {
	/** Starting with "app:" it stands for all widgets of a kind, and is listed once. */
	id: string;
	label: string;
	/** A switch says whether it is on. A plain item leaves it out. */
	checked?: boolean;
	/** The switch is an icon of its own in the tray or menu bar, not in the menu: a PNG data URL, or '' for
	 * a cup. */
	icon?: string;
};

/** What Settings lists. Mirrors `Active` in widgetsack/src/tray_items.rs. */
export type ActiveTrayItem = {
	id: string;
	label: string;
	icon: boolean;
	/** False: hidden in Settings. */
	shown: boolean;
};

/** A widget that is only in the tray, added in Settings. Mirrors `TrayWidget` in
 * widgetsack/src/tray_items.rs. */
export type TrayWidget = { id: string; type: TrayWidgetType; config: Record<string, unknown> };
/** What can be there, with the settings it starts with. */
export const TRAY_WIDGETS = {
	keepawake: { tray: false, trayIcon: true },
	button: { label: 'Button', tray: true }
};
export type TrayWidgetType = keyof typeof TRAY_WIDGETS;

/** Never an id that was used before: an item hidden in Settings stays hidden by its id. */
export function addTrayWidget(widgets: TrayWidget[], type: TrayWidgetType): TrayWidget[] {
	const id = `tray-${crypto.randomUUID().slice(0, 8)}`;
	return [...widgets, { id, type, config: { ...TRAY_WIDGETS[type] } }];
}

export type TrayRegistry = {
	/** Add or change the item that `owner` has. Returns its removal. */
	add(owner: string, item: TrayItem, onSelect: () => void): () => void;
	/** Send every change of the list, starting with the present one. Returns the way to stop. */
	connect(send: (items: TrayItem[]) => void): () => void;
	select(id: string): void;
};

/** A widget can have the same switch in the menu and as an icon. */
const key = (item: TrayItem) => `${item.id}${item.icon === undefined ? '' : ' icon'}`;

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
			seen.has(key(item)) ? [] : (seen.add(key(item)), [item])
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
