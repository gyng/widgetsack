import { useEffect, type RefObject } from 'react';
import { applyAssistantOps } from '../core/llm';
import type { MonitorLayout } from '../core/layoutTree';
import type { Plugin, StudioApi } from '../widgets/plugin';
import { rand } from '../widgets/canvas/editorOps';
import type { EditorOps } from '../widgets/canvas/useEditorModel';
import { useLatest } from '../widgets/canvas/useLatest';

type Options = {
	plugins: readonly Plugin[];
	monitorRef: RefObject<MonitorLayout>;
	previewing: boolean;
	commitOp: EditorOps['commitOp'];
};

/** Gives every plugin that asks for it (the AI provider's layout assistant) the editor: the layout as it
 * is now, and a way to change it as one undo step. Once, for as long as Studio is open. */
export function usePluginStudio({ plugins, monitorRef, previewing, commitOp }: Options): void {
	const previewingRef = useLatest(previewing);
	useEffect(() => {
		const api: StudioApi = {
			monitor: () => monitorRef.current,
			apply: (ops) => {
				if (previewingRef.current)
					return {
						applied: 0,
						addedIds: [],
						errors: ['The studio is previewing a template; exit the preview before editing.']
					};
				const { monitor, applied, addedIds, errors } = applyAssistantOps(
					monitorRef.current,
					ops,
					(type) => `${type}-${rand()}`
				);
				if (applied) {
					monitorRef.current = monitor; // a second call before the next render builds on this one
					commitOp((s) => ({ monitor, selectedId: addedIds.at(-1) ?? s.selectedId }));
				}
				return { applied, addedIds, errors };
			}
		};
		const cleanups = plugins.map((plugin) => {
			try {
				return plugin.studio?.(api);
			} catch (err) {
				console.warn(`plugin "${plugin.id}" studio hook failed`, err);
			}
		});
		return () => cleanups.forEach((cleanup) => cleanup?.());
	}, [plugins, monitorRef, previewingRef, commitOp]);
}
