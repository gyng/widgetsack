import {
	useCallback,
	useRef,
	useState,
	type ComponentProps,
	type ReactNode,
	type DragEvent as ReactDragEvent
} from 'react';
import { definitionReaches } from '../core/groupReferences';
import type { CatalogItem } from './canvas/editorOps';
import { startCatalogDrag } from './canvas/catalogDrag';
import { getMeta } from '../core/widget';
import type { WidgetDef } from '../core/layoutTree';
import {
	catalogGroups,
	LEGACY_GROUP,
	templateLabel,
	type CatalogGroup,
	type PaletteEntry
} from '../core/catalogGroups';
import { resolveTemplateOptions, type Template } from '../core/templates';
import { Action, Actions, Field, Input, Note } from '../studio/kit';
import { useCatalogFavourites } from './useCatalogFavourites';
import { useTemplateGroups } from './useTemplateGroups';
import { usePalettePreview } from './usePalettePreview';
import Dialog from '../studio/Dialog';
import CatalogEntryButton from './CatalogEntryButton';
import CatalogViewToggle from './CatalogViewToggle';
import PalettePreview from './PalettePreview';
import PaletteSection from './PaletteSection';
import Select from './Select';
import type { LayoutOp } from './ops';
import './leftColumn.css';

/** These start closed, as few people need them. So do ready-made groups, to keep the widgets near. */
const CLOSED = ['Home Assistant', LEGACY_GROUP];

// A template with options: its row opens a short form. The draft survives Cancel, and adding uses the
// same params as a cloned definition.
function TemplateSetupEntry({
	t,
	dragWith,
	onInsert,
	...entry
}: Omit<
	ComponentProps<typeof CatalogEntryButton>,
	'ariaLabel' | 'buttonRef' | 'hasPopup' | 'onActivate'
> & {
	t: Template;
	/** Dragging the row places it with the options as they are. */
	dragWith: (options: Record<string, string>) => (e: ReactDragEvent) => void;
	onInsert: (options: Record<string, string>) => void;
}) {
	const [opts, setOpts] = useState<Record<string, string>>(() => resolveTemplateOptions(t));
	const [open, setOpen] = useState(false);
	const trigger = useRef<HTMLButtonElement>(null);
	const set = (key: string, value: string) => setOpts((prev) => ({ ...prev, [key]: value }));
	return (
		<>
			<CatalogEntryButton
				{...entry}
				onDragStart={dragWith(opts)}
				buttonRef={trigger}
				hasPopup="dialog"
				ariaLabel={`Set up ${t.name}`}
				onActivate={() => setOpen(true)}
			/>
			{open && (
				<Dialog
					title={`Set up ${t.name}`}
					focus={'input, [role="combobox"]'}
					returnTo={trigger}
					onClose={() => setOpen(false)}
				>
					{/* All registered templates normalize params to an array. */}
					{t.params!.map((p) => {
						const name = p.label ?? p.key;
						return (
							<Field key={p.key} label={name}>
								{p.choices ? (
									<Select
										value={opts[p.key]}
										options={p.choices}
										onChange={(value) => set(p.key, value)}
										aria-label={`${t.name} — ${name}`}
									/>
								) : (
									<Input
										value={opts[p.key]}
										onChange={(e) => set(p.key, e.currentTarget.value)}
										aria-label={`${t.name} — ${name}`}
									/>
								)}
							</Field>
						);
					})}
					<Actions>
						<Action
							tone="primary"
							onClick={() => {
								onInsert(opts);
								setOpen(false);
							}}
						>
							Add to layout
						</Action>
						<Action tone="quiet" onClick={() => setOpen(false)}>
							Cancel
						</Action>
					</Actions>
				</Dialog>
			)}
		</>
	);
}

export type CatalogTab = 'Catalog' | 'My widgets';
export type WidgetCatalogProps = {
	/** Go to a group: clears the search, opens the group and moves there. A new object each time. */
	request?: { tab: CatalogTab };
	widgetTypes?: PaletteEntry[];
	defs?: WidgetDef[];
	editingDefId?: string | null;
	paletteSetup?: Record<string, ReactNode>;
	addInto?: string | null;
	addTargetName?: string | null;
	addDest?: string;
	onClearAddTarget?: () => void;
	onOp?: (op: LayoutOp) => void;
	onDeleteDef?: (id: string, name: string) => void;
	onPreviewTemplate?: (id: string) => void;
	context?: 'layout' | 'build';
	selectedDefId?: string | null;
	previewName?: string | null;
	onNewFromTemplate?: (id: string) => void;
	onNewFromWidget?: (type: string) => void;
	onOpenDefinition?: (id: string) => void;
	/** Build: more actions for a saved widget's row. */
	definitionActions?: (def: WidgetDef) => ReactNode;
	/** Build: something to show in place of a saved widget's row (its name field while renaming). */
	replaceDefinition?: (def: WidgetDef) => ReactNode;
	/** Shown after the last group. */
	footer?: ReactNode;
};

export default function WidgetCatalog({
	request,
	widgetTypes = [],
	defs = [],
	editingDefId = null,
	paletteSetup = {},
	addInto,
	addTargetName,
	addDest = 'floating',
	onClearAddTarget,
	onOp,
	onDeleteDef,
	onPreviewTemplate,
	context = 'layout',
	selectedDefId,
	previewName,
	onNewFromTemplate,
	onNewFromWidget,
	onOpenDefinition,
	definitionActions,
	replaceDefinition,
	footer
}: WidgetCatalogProps) {
	const build = context === 'build';
	const op = (value: LayoutOp) => onOp?.(value);
	const { favourites, toggle } = useCatalogFavourites();
	const [tiles, setTiles] = useState(() => {
		try {
			return localStorage.getItem('widgetsack.palette.view') === 'tiles';
		} catch {
			return false;
		}
	});
	const { palettePreview, showPreview, hidePreview } = usePalettePreview();
	const hover = { showPreview, hidePreview };
	const templateGroups = useTemplateGroups();
	const [filter, setFilter] = useState('');

	// The group a request asked for, until that group has taken focus.
	const [seenRequest, setSeenRequest] = useState<typeof request>();
	const [reveal, setReveal] = useState<CatalogTab | null>(null);
	const onRevealed = useCallback(() => setReveal(null), []);
	if (request && request !== seenRequest) {
		setSeenRequest(request);
		setReveal(request.tab);
		setFilter('');
	}
	const revealing = (tab: CatalogTab, index = 0) =>
		reveal === tab && index === 0 ? onRevealed : undefined;

	// One search narrows widgets, templates and saved widgets by name, type, description and group.
	const query = filter.trim().toLowerCase();
	const searching = !!query;
	const matches = (...parts: (string | undefined)[]): boolean =>
		!query || parts.some((part) => part?.toLowerCase().includes(query));
	const shownDefs = defs.filter(
		(d) =>
			matches(d.name) &&
			!(!build && editingDefId && definitionReaches({ version: 1, defs }, d.id, editingDefId))
	);
	const groups = catalogGroups(widgetTypes, templateGroups)
		.map((g) => ({
			...g,
			types: g.types.filter((w) => matches(w.label, w.type, getMeta(w.type)?.description, g.name)),
			templates: g.templates.filter((t) => matches(t.name, t.description, g.name))
		}))
		.filter((g) => g.types.length || g.templates.length);

	const dragging = (item: CatalogItem) => (e: ReactDragEvent) => {
		hidePreview();
		startCatalogDrag(e, item, defs);
	};
	const favourite = (key: string, name: string) => {
		const starred = favourites.includes(key);
		return (
			<Action
				tone="quiet"
				aria-label={starred ? `Remove ${name} from favourites` : `Add ${name} to favourites`}
				aria-pressed={starred}
				onClick={() => toggle(key)}
			>
				Favourite
			</Action>
		);
	};

	// Each entry shows in its own group, and again under Favourites (`copy`) with only that action.
	const defEntry = (d: WidgetDef, copy = false) => {
		const replacement = !copy && replaceDefinition?.(d);
		if (replacement) return <div key={d.id}>{replacement}</div>;
		const star = favourite(`definition:${d.id}`, d.name);
		return (
			<CatalogEntryButton
				key={`definition:${d.id}`}
				{...hover}
				ariaLabel={d.name}
				defId={copy ? undefined : d.id}
				on={d.id === selectedDefId}
				spec={{
					label: d.name,
					hint: build ? 'Click to edit this widget' : 'Click to add a linked copy · drag to place',
					node: d.child,
					size: d.size
				}}
				sample={tiles && <PalettePreview node={d.child} size={d.size} />}
				onActivate={() =>
					build ? onOpenDefinition?.(d.id) : op({ op: 'insertWidget', defId: d.id })
				}
				onDragStart={build ? undefined : dragging({ def: d.id })}
				action={star}
				more={
					!copy && (
						<>
							{definitionActions?.(d)}
							{star}
							{!build && (
								<Action
									tone="danger"
									title="Delete this custom widget (only if unused)"
									aria-label={`Delete ${d.name} from My widgets`}
									onClick={() =>
										onDeleteDef ? onDeleteDef(d.id, d.name) : op({ op: 'deleteDef', defId: d.id })
									}
								>
									Delete
								</Action>
							)}
						</>
					)
				}
			/>
		);
	};
	const templateEntry = (
		t: Template,
		{ copy = false, label = t.name, meta }: { copy?: boolean; label?: string; meta?: string } = {}
	) => {
		const star = favourite(`template:${t.id}`, t.name);
		const setup = !build && !!t.params?.length;
		const entry = {
			...hover,
			on: previewName === t.name,
			meta,
			spec: {
				label,
				desc: t.description,
				hint: build
					? 'Click to preview'
					: setup
						? 'Click to set up this template · drag to place'
						: 'Click to add a separate copy · drag to place',
				node: t.tree(),
				size: t.size
			},
			sample: tiles && <PalettePreview node={t.tree()} size={t.size} />,
			onDragStart: build || setup ? undefined : dragging({ template: t.id }),
			action: star,
			more: !copy && (build || onPreviewTemplate) && (
				<>
					{build ? (
						<Action
							title="Make an editable copy"
							aria-label={`Use ${t.name} template`}
							onClick={() => onNewFromTemplate?.(t.id)}
						>
							Use
						</Action>
					) : (
						<Action
							tone="quiet"
							aria-label={`Preview ${t.name} in the widget builder`}
							onClick={() => onPreviewTemplate!(t.id)}
						>
							Preview
						</Action>
					)}
					{star}
				</>
			)
		};
		return setup ? (
			<TemplateSetupEntry
				key={`template:${t.id}`}
				{...entry}
				t={t}
				dragWith={(options) => dragging({ template: t.id, options })}
				onInsert={(options) => op({ op: 'insertTemplate', templateId: t.id, options })}
			/>
		) : (
			<CatalogEntryButton
				key={`template:${t.id}`}
				{...entry}
				ariaLabel={build ? t.name : [t.name, t.description].filter(Boolean).join(' — ')}
				onActivate={() =>
					build ? onPreviewTemplate?.(t.id) : op({ op: 'insertTemplate', templateId: t.id })
				}
			/>
		);
	};
	const typeEntry = (w: PaletteEntry) => {
		const desc = getMeta(w.type)?.description;
		return (
			<CatalogEntryButton
				key={`widget:${w.type}`}
				{...hover}
				ariaLabel={[w.label, desc].filter(Boolean).join(' — ')}
				spec={{
					label: w.label,
					desc,
					hint: build
						? 'Click to start from this widget'
						: addInto
							? `Click to add into ${addInto} · drag to place`
							: 'Click to add · drag to place',
					type: w.type
				}}
				sample={tiles && <PalettePreview type={w.type} />}
				onActivate={() =>
					build ? onNewFromWidget?.(w.type) : op({ op: 'addWidget', widgetType: w.type })
				}
				onDragStart={build ? undefined : dragging({ type: w.type })}
				action={favourite(`widget:${w.type}`, w.label)}
			/>
		);
	};
	const groupEntries = ({ name, own, types, templates }: CatalogGroup) => {
		const widgets = types.map(typeEntry);
		const label = (t: Template) => templateLabel(t, name);
		// Widgets and templates of one name can both be here, so the name tells them apart.
		if (name === LEGACY_GROUP)
			return [
				...widgets,
				...templates.map((t) => templateEntry(t, { label: `${label(t)} template` }))
			];
		const meta = own ? undefined : 'template';
		return [...templates.map((t) => templateEntry(t, { label: label(t), meta })), ...widgets];
	};
	const starred = searching
		? []
		: [
				...shownDefs
					.filter((d) => favourites.includes(`definition:${d.id}`))
					.map((d) => defEntry(d, true)),
				...groups
					.flatMap((g) => g.templates)
					.filter((t) => favourites.includes(`template:${t.id}`))
					.map((t) => templateEntry(t, { copy: true })),
				...groups
					.flatMap((g) => g.types)
					.filter((w) => favourites.includes(`widget:${w.type}`))
					.map(typeEntry)
			];

	return (
		<>
			{palettePreview}
			<div className="st-search">
				<Input
					type="search"
					data-catalog-search={build ? undefined : ''}
					placeholder="Search"
					value={filter}
					onChange={(e) => setFilter(e.currentTarget.value)}
					aria-label={build ? 'Filter custom widgets and templates' : 'Filter the add palette'}
				/>
				<CatalogViewToggle
					tiles={tiles}
					onChange={(next) => {
						setTiles(next);
						try {
							localStorage.setItem('widgetsack.palette.view', next ? 'tiles' : 'rows');
						} catch {
							/* Keep this session usable. */
						}
					}}
				/>
			</div>
			{addTargetName ? (
				<div className="st-spread st-target">
					<span className="st-mute">Adding into {addTargetName}</span>
					<Action
						tone="quiet"
						title="Stop adding into this container"
						aria-label="Clear add target"
						onClick={() => onClearAddTarget?.()}
					>
						Clear
					</Action>
				</div>
			) : (
				addDest !== 'floating' && <Note>Adding {addDest}</Note>
			)}
			<div className="st-scroll" onWheel={hidePreview}>
				{starred.length > 0 && (
					<PaletteSection id="favourites" label="Favourites" tiles={tiles}>
						{starred}
					</PaletteSection>
				)}
				{(shownDefs.length > 0 || (build && !searching)) && (
					<PaletteSection
						id="my-widgets"
						label={build ? 'Saved' : 'My widgets'}
						tiles={tiles && shownDefs.length > 0}
						searching={searching}
						onReveal={revealing('My widgets')}
					>
						{shownDefs.length ? (
							shownDefs.map((d) => defEntry(d))
						) : (
							<Note>No custom widgets yet. Start from one below, then add it from Layout.</Note>
						)}
					</PaletteSection>
				)}
				{groups.map((g, index) => (
					<PaletteSection
						key={g.id}
						// Its own id where it starts closed: an older choice for `widgets:` meant the reverse.
						id={
							g.own ? `add-${g.id}` : `${CLOSED.includes(g.name) ? 'setup' : 'widgets'}:${g.name}`
						}
						folded={g.own || CLOSED.includes(g.name)}
						label={g.name}
						tiles={tiles}
						searching={searching}
						setup={g.own ? undefined : paletteSetup[g.name]}
						onReveal={revealing('Catalog', index)}
					>
						{groupEntries(g)}
					</PaletteSection>
				))}
				{searching && !groups.length && !shownDefs.length && (
					<p className="st-note" role="status">
						No matches for “{filter}”.
					</p>
				)}
				{footer}
			</div>
		</>
	);
}
