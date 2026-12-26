// Presets (saved layout slots): name the current monitor's arrangement,
// load one back (one undoable commit), delete a slot. Pure pack/unpack lives in core/savedLayout;
// this hook owns the layouts/ file I/O + the outcome line the Presets panel shows. The preset name
// arrives from the panel's inline field (no prompt()); only the destructive/overwriting steps keep
// a confirm(). Reads the live monitor via the editor's monitorRef so a save mid-render captures the
// committed tree, not a stale closure.
import { keys } from '../../keyNames';
import { errorText } from '../../core/errorText';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { safeFileStem } from '../../core/fileNames';
import type { Rect } from '../../core/layout';
import { layoutPicture } from '../../core/layoutPicture';
import type { Library, MonitorLayout } from '../../core/layoutTree';
import { packLayout, unpackLayout } from '../../core/savedLayout';
import { standalone } from '../../core/standaloneLayout';
import { deleteLayout, exportLayout, listLayouts, readLayout, saveLayoutAs } from '../../overlay';
import type { SectionId } from './studioSections';
import type { EditorModel } from './useEditorModel';

type Deps = {
	navSection: SectionId;
	editingDefId: string | null;
	monitorRef: React.RefObject<MonitorLayout>;
	library: Library | undefined;
	openLayout: EditorModel['openLayout'];
};

/** The last preset action's outcome, rendered inline by the Presets panel. */
export type PresetStatus = { kind: 'ok' | 'error'; message: string } | null;

export type SavedLayouts = {
	/** The saved presets (names), loaded when the Presets section is open. */
	layoutNames: string[];
	/** Where the widgets of each are, by name, once its file has been read. */
	pictures: Record<string, Rect[]>;
	/** The last save/load/delete outcome ("Saved X", or why it failed). */
	status: PresetStatus;
	/** Save this monitor's arrangement under `name` (from the panel's inline field). */
	saveCurrentLayout: (name: string) => Promise<void>;
	/** Write this monitor's arrangement to a file in Downloads, with the custom widgets it uses. */
	exportCurrentLayout: (name: string) => Promise<void>;
	loadSavedLayout: (name: string) => Promise<void>;
	deleteSavedLayout: (name: string) => Promise<void>;
};

const FINISH_EDITING = 'Finish editing the current custom widget (Done) before ';

export function useSavedLayouts({
	navSection,
	editingDefId,
	monitorRef,
	library,
	openLayout
}: Deps): SavedLayouts {
	const [layoutNames, setLayoutNames] = useState<string[]>([]);
	const [status, setStatus] = useState<PresetStatus>(null);
	const [files, setFiles] = useState<Record<string, MonitorLayout | null>>({});
	useEffect(() => {
		let alive = true;
		const read = async (name: string) => {
			const raw = await readLayout(name);
			return [name, raw ? unpackLayout(raw) : null];
		};
		void Promise.all(layoutNames.map(read)).then((entries) => {
			if (alive) setFiles(Object.fromEntries(entries));
		});
		return () => {
			alive = false;
		};
	}, [layoutNames]);
	const pictures = useMemo(
		() =>
			Object.fromEntries(
				Object.entries(files).map(([name, saved]) => [
					name,
					saved ? layoutPicture(saved, library) : []
				])
			),
		[files, library]
	);
	const loadRevision = useRef(0);
	useEffect(
		() => () => {
			loadRevision.current++;
		},
		[editingDefId]
	);

	// Load the saved layout names when the Presets section opens.
	useEffect(() => {
		if (navSection === 'sacks') listLayouts().then(setLayoutNames);
	}, [navSection]);

	const saveCurrentLayout = useCallback(
		async (rawName: string) => {
			if (editingDefId != null) {
				// Mid def-edit `monitor` is the def scratch, not the real layout — finish first (like sacks).
				setStatus({ kind: 'error', message: `${FINISH_EDITING}saving a layout.` });
				return;
			}
			const name = rawName.trim();
			if (!name) {
				setStatus({ kind: 'error', message: 'Enter a name for the saved layout.' });
				return;
			}
			const json = JSON.stringify(packLayout(monitorRef.current, name), null, '\t');
			let existing: string[];
			try {
				existing = await listLayouts(true);
			} catch (error) {
				setStatus({ kind: 'error', message: `Could not check saved layouts: ${errorText(error)}` });
				return;
			}
			const exists = existing.some((saved) => saved.toLowerCase() === name.toLowerCase());
			if (exists && !window.confirm(`Overwrite the saved layout “${name}”?`)) return;
			const path = await saveLayoutAs(name, json, exists);
			const names = await listLayouts();
			setLayoutNames(names);
			if (!path) {
				setStatus({
					kind: 'error',
					message:
						'Could not save the layout. Check the name and folder permissions, then try again.'
				});
				return;
			}
			setStatus({
				kind: 'ok',
				message: `Saved ${name}`
			});
		},
		[editingDefId, monitorRef]
	);

	const exportCurrentLayout = useCallback(
		async (rawName: string) => {
			if (editingDefId != null) {
				setStatus({ kind: 'error', message: `${FINISH_EDITING}exporting a layout.` });
				return;
			}
			const name = safeFileStem(rawName.trim(), 'my-layout');
			const layout = packLayout(standalone(monitorRef.current, library), name);
			try {
				const path = await exportLayout(name, JSON.stringify(layout, null, '\t'));
				setStatus({ kind: 'ok', message: `Exported to ${path}` });
			} catch (error) {
				setStatus({ kind: 'error', message: `Could not export the layout: ${errorText(error)}` });
			}
		},
		[editingDefId, monitorRef, library]
	);

	const loadSavedLayout = useCallback(
		async (name: string) => {
			if (editingDefId != null) {
				setStatus({ kind: 'error', message: `${FINISH_EDITING}loading a layout.` });
				return;
			}
			const revision = ++loadRevision.current;
			const target = monitorRef.current;
			const raw = await readLayout(name);
			if (revision !== loadRevision.current) return;
			if (target !== monitorRef.current) {
				setStatus({
					kind: 'error',
					message:
						'The layout changed while the saved layout was loading. Load it again to replace the current layout.'
				});
				return;
			}
			const mon = raw ? unpackLayout(raw) : null;
			if (!mon) {
				setStatus({ kind: 'error', message: `Could not read the saved layout “${name}”.` });
				return;
			}
			if (
				!window.confirm(
					`Replace this monitor’s layout with the saved layout “${name}”? (${keys('Ctrl+Z')} restores it.)`
				)
			) {
				return;
			}
			// One undoable commit replaces the current monitor; the persistence hook then writes it to
			// widgets.json for this monitor. Selection is cleared (the old ids are gone).
			openLayout(mon);
			setStatus({
				kind: 'ok',
				message: `Loaded layout ${name} — ${keys('Ctrl+Z')} restores the previous layout.`
			});
		},
		[editingDefId, monitorRef, openLayout]
	);

	const deleteSavedLayout = useCallback(async (name: string) => {
		if (!window.confirm(`Delete the saved layout “${name}”?`)) return;
		if (!(await deleteLayout(name))) {
			setStatus({ kind: 'error', message: `Could not delete the saved layout “${name}”.` });
			return;
		}
		const names = await listLayouts();
		setLayoutNames(names);
		setStatus({
			kind: 'ok',
			message: `Deleted ${name}`
		});
	}, []);

	return {
		layoutNames,
		pictures,
		status,
		saveCurrentLayout,
		exportCurrentLayout,
		loadSavedLayout,
		deleteSavedLayout
	};
}
