// The My widgets column: saved widgets (edit/rename/duplicate/delete), then the templates and built-in
// widgets to start from. The def-edit actions live in Studio (canvas/useDefEditor) and arrive as one
// grouped prop. Rename turns a row into a field. Lazy-loaded like the other studio panels.
import { useEffect, useRef, useState } from 'react';
import type { Library } from '../core/layoutTree';
import { listMetas, metaCategory } from '../core/widget';
import { widgetReferenceMarkdown } from '../core/widgetDocs';
import { copyToClipboard } from '../overlay';
import { Action, Head, Note, Section } from '../studio/kit';
import InlineName from '../studio/InlineName';
import type { DefEditor } from './canvas/useDefEditor';
import WidgetCatalog, { type WidgetCatalogProps } from './WidgetCatalog';
import WidgetStartDialog from './WidgetStartDialog';

type Props = {
	library: Library | undefined;
	editingDefId: string | null;
	/** The previewed template's name (read-only preview), to highlight its row. Null = none. */
	previewName: string | null;
	/** Accepted for its caller; an empty library explains itself in the list. */
	onNewFromWidget?: (type: string) => void;
	actions: Pick<
		DefEditor,
		| 'startNewWidget'
		| 'openExistingDef'
		| 'renameWidget'
		| 'cloneDefToEdit'
		| 'deleteWidget'
		| 'previewTemplate'
		| 'newFromTemplate'
	>;
};

export default function DesignerListPanel({
	library,
	editingDefId,
	previewName,
	onNewFromWidget,
	actions
}: Props) {
	// The row whose name is currently an inline field, if any.
	const [starting, setStarting] = useState(false);
	const [catalogRequest, setCatalogRequest] = useState<WidgetCatalogProps['request']>();
	const [renamingId, setRenamingId] = useState<string | null>(null);
	// A rename finished from the keyboard goes back to its row.
	const renamed = useRef<string | null>(null);
	useEffect(() => {
		if (renamingId || !renamed.current) return;
		document.querySelector<HTMLElement>(`[data-row-def="${CSS.escape(renamed.current)}"]`)?.focus();
		renamed.current = null;
	}, [renamingId]);
	// The "copy widget reference" outcome, shown under the button.
	const [copyStatus, setCopyStatus] = useState<'copied' | 'failed' | null>(null);
	const alive = useRef(true);
	useEffect(
		() => () => {
			alive.current = false;
		},
		[]
	);
	return (
		<>
			{starting && (
				<WidgetStartDialog
					onClose={() => setStarting(false)}
					onChoose={(tab) => {
						setCatalogRequest({ tab });
						setStarting(false);
					}}
					onBlank={() => {
						setStarting(false);
						actions.startNewWidget();
					}}
				/>
			)}
			<Head title="My widgets" />
			<div className="st-search">
				<Action tone="primary" aria-label="New custom widget" onClick={() => setStarting(true)}>
					New widget
				</Action>
			</div>
			<WidgetCatalog
				request={catalogRequest}
				context="build"
				defs={library?.defs}
				selectedDefId={editingDefId}
				previewName={previewName}
				onOpenDefinition={actions.openExistingDef}
				onPreviewTemplate={actions.previewTemplate}
				onNewFromTemplate={actions.newFromTemplate}
				widgetTypes={listMetas().map((m) => ({
					type: m.type,
					label: m.label ?? m.type,
					category: metaCategory(m)
				}))}
				onNewFromWidget={onNewFromWidget}
				replaceDefinition={(d) =>
					renamingId === d.id && (
						<InlineName
							key={d.name}
							name={d.name}
							ariaLabel={`Rename ${d.name}`}
							autoFocus
							onCommit={(name) => actions.renameWidget(d.id, name)}
							onDone={(byKey) => {
								setRenamingId(null);
								if (byKey) renamed.current = d.id;
							}}
						/>
					)
				}
				definitionActions={(d) => (
					<>
						<Action
							tone="quiet"
							aria-label={`Rename ${d.name}`}
							onClick={() => setRenamingId(d.id)}
						>
							Rename
						</Action>
						<Action
							tone="quiet"
							aria-label={`Duplicate ${d.name}`}
							onClick={() => actions.cloneDefToEdit(d.id)}
						>
							Duplicate
						</Action>
						<Action
							tone="danger"
							aria-label={`Delete ${d.name}`}
							onClick={() => actions.deleteWidget(d.id, d.name)}
						>
							Delete
						</Action>
					</>
				)}
				footer={
					<Section title="For an assistant">
						<Note>Every widget type and its settings, as Markdown to paste into an AI chat.</Note>
						<Action
							onClick={async () => {
								const md = widgetReferenceMarkdown(listMetas());
								const ok = await copyToClipboard(md);
								if (alive.current) setCopyStatus(ok ? 'copied' : 'failed');
							}}
						>
							Copy widget reference
						</Action>
						{copyStatus && (
							<p className="st-note" role="status">
								{copyStatus === 'copied' ? 'Copied.' : 'Copy failed. Try again.'}
							</p>
						)}
					</Section>
				}
			/>
		</>
	);
}
