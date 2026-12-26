// What an App Launcher shows: a list to order, and a picker with the apps on this computer.
import { useEffect, useMemo, useState } from 'react';
import { installedApps } from '../../bridge/apps';
import {
	addItem,
	itemName,
	launcherItems,
	MAX_LAUNCHER_ITEMS,
	updateItem,
	type InstalledApp,
	type LauncherItem
} from '../../core/launcher';
import { moveItem } from '../../core/reorder';
import Select from '../../widgets/Select';
import { Field, Input, Note } from '../kit';
import ReorderList from './ReorderList';

const OTHER = ':other';

export default function LauncherEditor({
	value,
	onChange
}: {
	value: unknown;
	/** `typed`: one key press of many, so the edits fold into one undo step. */
	onChange: (items: LauncherItem[], typed?: boolean) => void;
}) {
	const items = useMemo(() => launcherItems(value), [value]);
	const [open, setOpen] = useState<string | null>(null);
	const [apps, setApps] = useState<InstalledApp[]>([]);
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		let current = true;
		installedApps().then(
			(found) => current && setApps(found),
			() => current && setFailed(true)
		);
		return () => {
			current = false;
		};
	}, []);

	const add = (target: string) => {
		const app = apps.find((known) => known.target === target) ?? { name: '', target: '' };
		const next = addItem(items, app);
		// An app is ready as it is; anything else still needs an address.
		setOpen(app.target ? null : next[items.length].id);
		onChange(next);
	};
	const full = items.length >= MAX_LAUNCHER_ITEMS;
	return (
		<>
			{items.length === 0 && <Note>Nothing here yet. Add an app, a folder or a website.</Note>}
			<ReorderList
				label="Launcher items"
				noun="item"
				items={items.map((item) => ({ id: item.id, name: itemName(item) || 'New item', meta: '' }))}
				open={open}
				onOpen={setOpen}
				onMove={(id, index) => onChange(moveItem(items, id, index))}
				onRemove={(id) => onChange(items.filter((item) => item.id !== id))}
			>
				{(id) => {
					const item = items.find((one) => one.id === id)!;
					const text = (key: 'name' | 'target', label: string, placeholder: string) => (
						<Field label={label}>
							<Input
								aria-label={label}
								value={item[key]}
								placeholder={placeholder}
								onInput={(e) =>
									onChange(updateItem(items, id, { [key]: e.currentTarget.value }), true)
								}
							/>
						</Field>
					);
					return (
						<>
							{text('name', 'Name', itemName({ ...item, name: '' }) || 'Automatic')}
							{text('target', 'Opens', 'A folder, or https://…')}
						</>
					);
				}}
			</ReorderList>
			<Select
				value=""
				placeholder={full ? `At most ${MAX_LAUNCHER_ITEMS} items` : 'Add an app…'}
				disabled={full}
				searchable
				options={[
					{ value: OTHER, label: 'A folder, file or website…' },
					...apps.map(({ name, target }) => ({ value: target, label: name }))
				]}
				onChange={add}
				aria-label="Add an item"
			/>
			{failed && <Note>The apps on this computer could not be listed.</Note>}
		</>
	);
}
