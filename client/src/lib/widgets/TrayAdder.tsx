// Puts a widget in the tray (on a Mac, the menu bar) without one on the desktop. Every change is saved and
// shown at once; the main overlay runs them (overlay/TrayWidgets.tsx).
import { useEffect, useRef, useState } from 'react';
import { errorText } from '../core/errorText';
import { getAppPrefs } from '../appUpdate';
import { setTrayWidgets } from '../bridge/trayItems';
import { moveItem } from '../core/reorder';
import {
	addTrayWidget,
	TRAY_WIDGETS,
	type TrayWidget,
	type TrayWidgetType
} from '../core/trayItems';
import { getMeta } from '../core/widget';
import { onMac } from '../keyNames';
import { Label, Note } from '../studio/kit';
import ReorderList from '../studio/properties/ReorderList';
import Select from './Select';
import WidgetConfig from './WidgetConfig';

const ADD_TO = onMac ? 'Add to the menu bar' : 'Add to the tray';
const kinds = Object.keys(TRAY_WIDGETS) as TrayWidgetType[];
const nameOf = (type: string) => getMeta(type)!.label!;

export default function TrayAdder() {
	const [widgets, setWidgets] = useState<TrayWidget[] | null>(null);
	const [open, setOpen] = useState<string | null>(null);
	const [error, setError] = useState('');
	useEffect(() => {
		let current = true;
		void getAppPrefs().then((prefs) => current && setWidgets(prefs.tray_widgets));
		return () => {
			current = false;
		};
	}, []);
	// One write at a time, in order: a slow one must not land on top of a newer one.
	const writes = useRef<Promise<unknown>>(Promise.resolve());
	const save = (next: TrayWidget[]) => {
		setWidgets(next);
		writes.current = writes.current
			.then(() => setTrayWidgets(next))
			.then(
				() => setError(''),
				(err) => setError(errorText(err))
			);
	};
	if (!widgets) return null;
	return (
		<>
			<Label>{ADD_TO}</Label>
			{error && <Note tone="error">Not saved: {error}</Note>}
			<ReorderList
				label={onMac ? 'Only in the menu bar' : 'Only in the tray'}
				noun="item"
				items={widgets.map(({ id, type, config }) => ({
					id,
					name: String(config.label || nameOf(type))
				}))}
				open={open}
				onOpen={setOpen}
				onMove={(id, index) => save(moveItem(widgets, id, index))}
				onRemove={(id) => save(widgets.filter((widget) => widget.id !== id))}
			>
				{(id) => {
					const { type, config } = widgets.find((widget) => widget.id === id)!;
					return (
						<>
							{type === 'button' && !(config.actions as unknown[] | undefined)?.length && (
								<Note>Shows once it has an action.</Note>
							)}
							<WidgetConfig
								id={id}
								type={type}
								config={config}
								skip={type === 'button' ? 'tray' : undefined}
								onChange={(next) =>
									save(widgets.map((w) => (w.id === id ? { ...w, config: next } : w)))
								}
							/>
						</>
					);
				}}
			</ReorderList>
			<Select
				value=""
				placeholder="Add…"
				options={kinds
					.filter((kind) => kind !== 'keepawake' || !widgets.some(({ type }) => type === kind))
					.map((kind) => ({ value: kind, label: nameOf(kind) }))}
				onChange={(kind) => {
					const next = addTrayWidget(widgets, kind as TrayWidgetType);
					setOpen(next.at(-1)!.id);
					save(next);
				}}
				aria-label={ADD_TO}
			/>
			<Note>These need no widget on your desktop.</Note>
		</>
	);
}
