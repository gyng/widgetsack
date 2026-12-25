// Layouts, on the Saved and shared page: keep this monitor's under a name or in a file, and put a saved
// or built-in one in its place. Purely a view: the file I/O and the outcome line live in
// canvas/useSavedLayouts and arrive as props.
import { useState } from 'react';
import type { Rect } from '../core/layout';
import type { PresetStatus } from './canvas/useSavedLayouts';
import { aboutBuiltin, isBuiltinLayout, plainName } from '../core/builtinLayouts';
import { Action, Input, Item, Label, LayoutPicture, Note } from '../studio/kit';
import './SavedLayoutsPanel.css';

export type SavedLayoutsProps = {
	layoutNames: string[];
	/** Where the widgets of each are; one that isn't read yet has none. */
	pictures: Record<string, Rect[]>;
	status: PresetStatus;
	onSave: (name: string) => void;
	onExport: (name: string) => void;
	onLoad: (name: string) => void;
	onDelete: (name: string) => void;
};

export default function SavedLayoutsPanel({
	layoutNames,
	pictures,
	status,
	onSave,
	onExport,
	onLoad,
	onDelete
}: SavedLayoutsProps) {
	const [name, setName] = useState('');
	const row = (n: string) => (
		<Item
			key={n}
			name={plainName(n)}
			help={aboutBuiltin(n)}
			picture={<LayoutPicture rects={pictures[n] ?? []} />}
			onClick={() => onLoad(n)}
			actions={
				!isBuiltinLayout(n) && (
					<Action aria-label={`Delete saved layout ${n}`} onClick={() => onDelete(n)}>
						Delete
					</Action>
				)
			}
		/>
	);
	const own = layoutNames.filter((n) => !isBuiltinLayout(n));
	return (
		<section className="st-saved">
			<Label>This monitor</Label>
			<Note>
				Save its layout to use it again, or export it to a file in Downloads. A file includes
				settings such as web addresses, so check it before you share it.
			</Note>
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
				<Action aria-label="Export layout" onClick={() => onExport(name)}>
					Export
				</Action>
			</form>
			{status && (
				<p
					className="st-note"
					data-tone={status.kind}
					role={status.kind === 'error' ? 'alert' : 'status'}
				>
					{status.message}
				</p>
			)}
			<Label>Your layouts</Label>
			<Note>
				{own.length
					? 'Select one to use it on this monitor. Undo goes back.'
					: 'None yet. Layouts you save are listed here.'}
			</Note>
			{own.map(row)}
			<Label>Built in</Label>
			<div className="st-saved-grid">{layoutNames.filter(isBuiltinLayout).map(row)}</div>
		</section>
	);
}
