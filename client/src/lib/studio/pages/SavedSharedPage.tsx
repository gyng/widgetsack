// Saved and shared page: layouts you saved for yourself, and sacks (bundles of widgets, theme and
// colors) you export or import. Purely a view over useSavedLayouts and useSacks.
import SavedLayoutsPanel, { type SavedLayoutsProps } from '../../widgets/SavedLayoutsPanel';
import LayoutSwitcher, { type LayoutSwitcherProps } from '../../widgets/LayoutSwitcher';
import { sackSummary, type SackInfo, type SackNotice } from '../../widgets/canvas/useSacks';
import { Action, Head, Input, Item, Label, Note } from '../kit';

export type SavedSharedPageProps = {
	layouts: SavedLayoutsProps;
	monitors: LayoutSwitcherProps['monitors'];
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

export default function SavedSharedPage({ layouts, monitors, sacks }: SavedSharedPageProps) {
	const { infos, exportName, exportNameError, notice } = sacks;
	return (
		<>
			<Head title="Saved and shared" />
			<SavedLayoutsPanel {...layouts} />
			<section className="st-saved">
				<LayoutSwitcher layoutNames={layouts.layoutNames} monitors={monitors} />
			</section>
			<section className="st-saved">
				<Label>Sacks</Label>
				<Note>
					A sack is a file with your own widgets, theme and colors, to share. Importing one adds to
					what you have and leaves your layout alone.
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
						name={sack.name}
						meta={sackSummary(sack)}
						title="Import this sack’s widgets and theme"
						onClick={() => sacks.onImport(sack.name)}
					/>
				))}
				{infos.length === 0 && (
					<Note>None yet. Sacks you export or put in the folder are listed here.</Note>
				)}
			</section>
		</>
	);
}
