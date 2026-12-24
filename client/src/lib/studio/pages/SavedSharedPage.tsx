// Saved and shared page: layouts you saved for yourself, and sacks (bundles of widgets, theme and
// colors) you export or import. Purely a view over useSavedLayouts and useSacks.
import { plainName } from '../../core/builtinLayouts';
import SavedLayoutsPanel, { type SavedLayoutsProps } from '../../widgets/SavedLayoutsPanel';
import { sackSummary, type SackInfo, type SackNotice } from '../../widgets/canvas/useSacks';
import { Action, Head, Input, Item, Label, Note } from '../kit';

export type SavedSharedPageProps = {
	layouts: SavedLayoutsProps;
	sacks: {
		infos: SackInfo[];
		exportName: string;
		onExportName: (name: string) => void;
		exportNameError: string | null;
		notice: SackNotice | null;
		onExport: () => void;
		onImport: (name: string) => void;
		onOpenFolder: () => void;
	};
};

export default function SavedSharedPage({ layouts, sacks }: SavedSharedPageProps) {
	const { infos, exportName, exportNameError, notice } = sacks;
	return (
		<>
			<Head title="Saved and shared" />
			<SavedLayoutsPanel {...layouts} />
			<section className="st-saved">
				<Label>Sacks</Label>
				<Note>
					A sack holds your widgets, theme and colors, ready to share. Importing one adds to what
					you have.
				</Note>
				<form
					className="st-save"
					onSubmit={(e) => {
						e.preventDefault();
						sacks.onExport();
					}}
				>
					<Input
						value={exportName}
						placeholder="Sack name"
						aria-label="Sack name"
						aria-invalid={exportNameError !== null}
						onChange={(e) => sacks.onExportName(e.currentTarget.value)}
					/>
					<Action type="submit" disabled={exportNameError !== null}>
						Export
					</Action>
				</form>
				{exportNameError && exportName.trim() !== '' && <Note tone="error">{exportNameError}</Note>}
				{notice && (
					<div role={notice.tone === 'error' ? 'alert' : 'status'}>
						<p className="st-note" data-tone={notice.tone}>
							{notice.text}
						</p>
						{notice.path && (
							<>
								<p className="st-note st-saved-path">{notice.path}</p>
								<Action onClick={sacks.onOpenFolder}>Open sacks folder</Action>
							</>
						)}
					</div>
				)}
				{infos.map((sack) => (
					<Item
						key={sack.name}
						name={plainName(sack.name)}
						meta={`${plainName(sack.name) === sack.name ? '' : 'Built in · '}${sackSummary(sack)}`}
						title="Import this sack’s widgets and theme"
						onClick={() => sacks.onImport(sack.name)}
					/>
				))}
				{infos.length === 0 && <Note>No sacks yet.</Note>}
			</section>
		</>
	);
}
