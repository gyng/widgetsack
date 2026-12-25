// Saved layouts (one group of the Saved and shared page): save this monitor's arrangement under a name,
// load one back, delete one. Purely a view: the file I/O and the outcome line live in
// canvas/useSavedLayouts and arrive as props.
import { useState } from 'react';
import type { PresetStatus } from './canvas/useSavedLayouts';
import { isBuiltinLayout, plainName } from '../core/builtinLayouts';
import { Action, Input, Item, Label, Note } from '../studio/kit';
import './SavedLayoutsPanel.css';

export type SavedLayoutsProps = {
	layoutNames: string[];
	status: PresetStatus;
	onSave: (name: string) => void;
	onExport: (name: string) => void;
	onLoad: (name: string) => void;
	onDelete: (name: string) => void;
};

export default function SavedLayoutsPanel({
	layoutNames,
	status,
	onSave,
	onExport,
	onLoad,
	onDelete
}: SavedLayoutsProps) {
	const [name, setName] = useState('');
	return (
		<section className="st-saved">
			<Label>Layouts</Label>
			<Note>Save this monitor’s layout. Select a saved one to use it here; Undo goes back.</Note>
			<form
				className="st-save"
				onSubmit={(e) => {
					e.preventDefault();
					onSave(name);
				}}
			>
				<Input
					value={name}
					placeholder="Layout name"
					aria-label="Layout name"
					onChange={(e) => setName(e.currentTarget.value)}
				/>
				<Action type="submit" disabled={!name.trim()}>
					Save
				</Action>
			</form>
			<Action onClick={() => onExport(name)}>Export layout</Action>
			<Note>
				Exporting puts a file in Downloads, with this monitor’s widgets and their settings, such as
				web addresses. Check it before you share it.
			</Note>
			{status && (
				<p
					className="st-note"
					data-tone={status.kind}
					role={status.kind === 'error' ? 'alert' : 'status'}
				>
					{status.message}
				</p>
			)}
			{layoutNames.map((n) => (
				<Item
					key={n}
					name={plainName(n)}
					meta={isBuiltinLayout(n) ? 'Built in' : undefined}
					title="Replace this monitor’s layout with this one"
					onClick={() => onLoad(n)}
					actions={
						!isBuiltinLayout(n) && (
							<Action aria-label={`Delete saved layout ${n}`} onClick={() => onDelete(n)}>
								Delete
							</Action>
						)
					}
				/>
			))}
			{layoutNames.length === 0 && <Note>No saved layouts yet.</Note>}
		</section>
	);
}
