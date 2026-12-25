// Settings → Menu bar (macOS): the readings beside the icon and the widgets in the panel under it.
// Every change is saved and shown at once.
import { useContext, useEffect, useRef, useState } from 'react';
import { listThemes } from '../bridge/themes';
import { loadMenuBarConfig, saveMenuBarConfig } from '../bridge/menubar';
import { BUILTIN_THEMES, builtinName } from '../core/builtinThemes';
import {
	addPanelWidget,
	MAX_MENU_BAR_ITEMS,
	MAX_MENU_BAR_WIDGETS,
	MAX_SEPARATOR,
	MENU_BAR_FONTS,
	MENU_BAR_ICONS,
	MENU_BAR_PANEL,
	MENU_BAR_TEXT,
	MENU_BAR_WEIGHTS,
	MENU_BAR_WIDGETS,
	menuBarConfig,
	menuBarDraft,
	nameNewItems,
	panelConfig,
	panelFit,
	updatePanelWidget,
	type MenuBarConfig,
	type MenuBarDraft,
	type MenuBarLook,
	type MenuBarWidget
} from '../core/menuBar';
import { sourceCatalogEntries } from '../core/plugin';
import { moveItem } from '../core/reorder';
import { sensorCatalog } from '../core/sensors';
import { fieldGroups, getMeta } from '../core/widget';
import { Action, Actions, Field, Input, Label, Note, Range, Switch } from '../studio/kit';
import ConfigFieldRow from '../studio/properties/ConfigFieldRow';
import ReadingsEditor from '../studio/properties/ReadingsEditor';
import ReorderList from '../studio/properties/ReorderList';
import { sensorOptions } from '../studio/properties/WidgetProperties';
import Icon from './Icon';
import './MenuBarSettings.css';
import { menuBarImage } from './menuBarImage';
import { paletteItems } from './registry';
import Select, { type SelectOption } from './Select';
import { TelemetryHubContext } from './telemetryContext';

const NOTHING = new Set<string>();
const nameOf = (type: string) => getMeta(type)?.label ?? type;

export default function MenuBarSettings() {
	const hub = useContext(TelemetryHubContext);
	const [draft, setDraft] = useState<MenuBarDraft | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [open, setOpen] = useState<string | null>(null);
	const [sensors] = useState<SelectOption[]>(() => {
		const entries = sourceCatalogEntries();
		return sensorOptions(
			sensorCatalog([...(hub?.sensorIds() ?? []), ...entries.map((entry) => entry.id)]),
			Object.fromEntries(entries.map((entry) => [entry.id, entry])),
			hub
		);
	});
	const failed = (err: unknown) => setError(err instanceof Error ? err.message : String(err));

	useEffect(() => {
		let current = true;
		loadMenuBarConfig().then(
			(config) => current && setDraft(menuBarDraft(config)),
			(err) => current && failed(err)
		);
		return () => {
			current = false;
		};
	}, []);

	// One write at a time, in order: a slow one must not land on top of a newer one.
	const writes = useRef<Promise<unknown>>(Promise.resolve());
	const save = (config: MenuBarConfig | null) => {
		const write = writes.current.then(() => saveMenuBarConfig(config));
		writes.current = write.then(() => setError(null), failed);
		return write;
	};
	// The newest draft, for a change that was started earlier: an image that took a moment to read.
	const newest = useRef<MenuBarDraft | null>(null);
	const show = (next: MenuBarDraft) => {
		newest.current = next;
		setDraft(next);
	};
	const update = (patch: Partial<MenuBarDraft>) => {
		const next = { ...(newest.current ?? draft!), ...patch };
		show(next);
		void save(menuBarConfig(next)).catch(() => undefined);
	};
	const reset = () => {
		setOpen(null);
		const before = newest.current;
		save(null).then(
			// An edit made meanwhile was saved after the reset, so it is the one to show.
			(config) => before === newest.current && show(menuBarDraft(config)),
			() => undefined
		);
	};

	const problem = error && <Note tone="error">Couldn’t change the menu bar: {error}</Note>;
	if (!draft) return problem || <Note>Loading…</Note>;
	const { enabled, items, widgets, look } = draft;
	const restyle = (patch: Partial<MenuBarLook>) =>
		update({ look: { ...(newest.current ?? draft).look, ...patch } });
	const read = (id: string) => hub?.sensor(id).getSnapshot().value ?? null;
	const add = (type: string) => {
		const next = addPanelWidget(widgets, type, read);
		setOpen(next.at(-1)!.id);
		update({ widgets: next });
	};

	return (
		<>
			<Field
				label="Show readings and panel"
				help={enabled ? undefined : 'Only the icon shows. Click it to open Studio.'}
			>
				<Switch checked={enabled} onChange={(e) => update({ enabled: e.currentTarget.checked })} />
			</Field>
			{problem}
			<IconChoice look={look} enabled={enabled} onChange={restyle} />
			{enabled && (
				<>
					<div className="st-second" role="group" aria-label="Beside the icon">
						<Label>Beside the icon</Label>
						<ReadingsEditor
							only="named"
							max={MAX_MENU_BAR_ITEMS}
							value={items}
							options={sensors}
							onChange={(next) => update({ items: nameNewItems(items, next) })}
						/>
						<TextStyle look={look} onChange={restyle} />
					</div>
					<div className="st-second" role="group" aria-label="In the panel">
						<Label>In the panel</Label>
						{widgets.length === 0 && <Note>Empty: clicking the icon opens Studio.</Note>}
						<ReorderList
							label="Panel widgets"
							noun="widget"
							items={widgets.map(({ id, type }) => ({ id, name: nameOf(type) }))}
							open={open}
							onOpen={setOpen}
							onMove={(id, index) => update({ widgets: moveItem(widgets, id, index) })}
							onRemove={(id) => update({ widgets: widgets.filter((widget) => widget.id !== id) })}
						>
							{(id) => (
								<PanelWidgetFields
									widget={widgets.find((widget) => widget.id === id)!}
									sensors={sensors}
									onPatch={(patch) =>
										update({ widgets: updatePanelWidget(widgets, id, patch, read) })
									}
								/>
							)}
						</ReorderList>
						<Select
							value=""
							placeholder={
								widgets.length < MAX_MENU_BAR_WIDGETS
									? 'Add a widget…'
									: `At most ${MAX_MENU_BAR_WIDGETS} widgets`
							}
							disabled={widgets.length >= MAX_MENU_BAR_WIDGETS}
							options={paletteItems(true)
								.filter(({ type }) => MENU_BAR_WIDGETS.has(type))
								.map(({ type, label }) => ({ value: type, label }))}
							onChange={add}
							aria-label="Add a widget"
						/>
						<PanelStyle look={look} onChange={restyle} />
					</div>
				</>
			)}
			<Actions>
				<Action tone="quiet" onClick={reset}>
					Reset menu bar
				</Action>
			</Actions>
		</>
	);
}

type LookProps = { look: MenuBarLook; onChange: (patch: Partial<MenuBarLook>) => void };

function IconChoice({ look, enabled, onChange }: LookProps & { enabled: boolean }) {
	const file = useRef<HTMLInputElement>(null);
	const [error, setError] = useState<string | null>(null);
	const choose = async (picked?: File) => {
		if (!picked) return;
		try {
			const own = await menuBarImage(picked);
			setError(null);
			onChange({ icon: 'custom', ...own });
		} catch (err) {
			setError((err as Error).message);
		}
	};
	const pick = (icon: string) => {
		if (icon === 'custom' && !look.image) file.current!.click();
		else onChange({ icon });
	};
	return (
		<div className="st-second" role="group" aria-label="Icon">
			<Label>Icon</Label>
			<div className="mb-icons" role="radiogroup" aria-label="Menu bar icon">
				{MENU_BAR_ICONS.map(({ value, label }) => (
					<button
						key={value}
						type="button"
						className="mb-icon"
						role="radio"
						aria-checked={look.icon === value}
						{...(value !== 'custom' && { title: label, 'aria-label': label })}
						onClick={() => pick(value)}
					>
						{value === 'none' ? (
							'None'
						) : value !== 'custom' ? (
							<Icon name={value} size={18} />
						) : look.image ? (
							<>
								{look.tint ? (
									<span className="mb-shape" style={{ maskImage: `url("${look.image}")` }} />
								) : (
									<img src={look.image} alt="" width={18} height={18} />
								)}
								{label}
							</>
						) : (
							'Upload image…'
						)}
					</button>
				))}
			</div>
			<input
				ref={file}
				type="file"
				accept="image/*"
				hidden
				aria-label="Icon image"
				onChange={(e) => {
					void choose(e.currentTarget.files?.[0]);
					e.currentTarget.value = ''; // so the same file can be picked again
				}}
			/>
			{error && <Note tone="error">{error}</Note>}
			{look.icon === 'custom' && (
				<>
					<Field label="Match the menu bar color" help="Uses only the shape of the image.">
						<Switch
							checked={look.tint}
							onChange={(e) => onChange({ tint: e.currentTarget.checked })}
						/>
					</Field>
					<Actions>
						<Action onClick={() => file.current!.click()}>Change image…</Action>
					</Actions>
				</>
			)}
			{look.icon === 'none' && (
				<Note>
					{enabled
						? 'The cat comes back when there are no readings, and a cup shows while Keep awake is on.'
						: 'The cat stays while readings are off, so there is something to click.'}
				</Note>
			)}
		</div>
	);
}

function TextStyle({ look, onChange }: LookProps) {
	const { min, max } = MENU_BAR_TEXT;
	return (
		<>
			<Field label="Font">
				<Select
					value={look.font}
					options={MENU_BAR_FONTS}
					onChange={(font) => onChange({ font })}
					aria-label="Menu bar font"
				/>
			</Field>
			<Field label="Weight">
				<Select
					value={look.weight}
					options={MENU_BAR_WEIGHTS}
					onChange={(weight) => onChange({ weight })}
					aria-label="Menu bar font weight"
				/>
			</Field>
			<Field label="Text size">
				<Select
					value={String(look.size)}
					options={[
						{ value: '0', label: 'Same as macOS' },
						...Array.from({ length: max - min + 1 }, (_, i) => {
							const size = String(min + i);
							return { value: size, label: `${size} pt` };
						})
					]}
					onChange={(size) => onChange({ size: Number(size) })}
					aria-label="Menu bar text size"
				/>
			</Field>
			<Field label="Between readings" help="Two spaces to start with. Try · or |.">
				<Input
					aria-label="Between readings"
					value={look.separator}
					maxLength={MAX_SEPARATOR}
					onChange={(e) => onChange({ separator: e.currentTarget.value })}
				/>
			</Field>
		</>
	);
}

function PanelStyle({ look, onChange }: LookProps) {
	const [own, setOwn] = useState<string[]>([]);
	useEffect(() => {
		let current = true;
		void listThemes().then((names) => current && setOwn(names));
		return () => {
			current = false;
		};
	}, []);
	const { min, max } = MENU_BAR_PANEL;
	return (
		<>
			<Field label="Theme">
				<Select
					value={look.theme}
					options={[
						{ value: '', label: 'Match macOS' },
						...own.map((name) => ({ value: name, label: name })),
						...BUILTIN_THEMES.map(({ id, name }) => ({ value: builtinName(id), label: name }))
					]}
					searchable
					onChange={(theme) => onChange({ theme })}
					aria-label="Panel theme"
				/>
			</Field>
			<Field label="Width">
				<Range
					aria-label="Panel width"
					min={min}
					max={max}
					step={20}
					value={look.width}
					readout={`${look.width} px`}
					onChange={(e) => onChange({ width: Number(e.currentTarget.value) })}
				/>
			</Field>
		</>
	);
}

function PanelWidgetFields({
	widget,
	sensors,
	onPatch
}: {
	widget: MenuBarDraft['widgets'][number];
	sensors: SelectOption[];
	onPatch: (patch: Partial<MenuBarWidget>) => void;
}) {
	const meta = getMeta(widget.type);
	const config = panelConfig(widget);
	const instance = {
		id: widget.id,
		type: widget.type,
		rect: { x: 0, y: 0, w: 0, h: widget.height },
		config
	};
	const fields = fieldGroups(meta?.configFields ?? [], config)
		.flatMap((group) => group.fields)
		.filter((field) => field.kind !== 'expr');
	return (
		<>
			{(meta?.binds ?? 'scalar') !== 'none' && (
				<Field label="Sensor">
					<Select
						value={widget.sensor ?? ''}
						options={sensors}
						placeholder="None"
						searchable
						onChange={(sensor) => onPatch({ sensor })}
						aria-label="Widget sensor"
					/>
				</Field>
			)}
			{fields.map((field) => (
				<ConfigFieldRow
					key={field.key}
					widget={instance}
					field={field}
					context={{
						dirty: NOTHING,
						showHelp: false,
						sensors: sensors.map(({ value }) => value),
						sensorChoices: sensors,
						entities: [],
						catalogs: {},
						defaultOf: ({ key, default: fallback }) => fallback ?? meta!.defaultConfig?.[key],
						setConfig: (key, value) => onPatch({ config: { ...widget.config, [key]: value } })
					}}
				/>
			))}
			{panelFit(widget) === null && (
				<Field label="Height">
					<Input
						type="number"
						aria-label="Widget height"
						min={20}
						max={600}
						value={widget.height}
						onChange={(e) => onPatch({ height: Number(e.currentTarget.value) })}
					/>
				</Field>
			)}
		</>
	);
}
