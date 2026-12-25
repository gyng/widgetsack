// Gives a widget an item in the tray menu for as long as it is on the desktop. Only the overlay connects
// the registry to the menu (Overlay.tsx), so in Studio and the menu bar panel this does nothing.
import { useEffect, useId } from 'react';
import { createTrayRegistry, type TrayItem } from '../core/trayItems';
import { useLatest } from '../widgets/canvas/useLatest';

export const trayRegistry = createTrayRegistry();

/** `item` null: none. */
export function useTrayItem(item: TrayItem | null, onSelect: () => void): void {
	const owner = useId();
	const select = useLatest(onSelect);
	const { id, label, checked, icon } = item ?? {};
	useEffect(() => {
		if (id === undefined || label === undefined) return;
		return trayRegistry.add(owner, { id, label, checked, icon }, () => select.current());
	}, [owner, id, label, checked, icon, select]);
}
