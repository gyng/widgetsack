// Settings → Menu bar (macOS): the readings beside the icon and the widgets in the panel under it.
// Every change is saved and shown at once.
import { useContext, useEffect, useRef, useState } from 'react';
import { loadMenuBarConfig, saveMenuBarConfig } from '../bridge/menubar';
import {
	addPanelWidget,
	MAX_MENU_BAR_ITEMS,
	MAX_MENU_BAR_WIDGETS,
	MENU_BAR_WIDGETS,
	menuBarConfig,
	menuBarDraft,
	nameNewItems,
	panelConfig,
	panelFit,
	updatePanelWidget,
	type MenuBarConfig,
	type MenuBarDraft,
	type MenuBarWidget
} from '../core/menuBar';
import { sourceCatalogEntries } from '../core/plugin';
import { moveItem } from '../core/reorder';
import { sensorCatalog } from '../core/sensors';
import { fieldGroups, getMeta } from '../core/widget';
import { Action, Actions, Field, Input, Label, Note, Switch } from '../studio/kit';
import ConfigFieldRow from '../studio/properties/ConfigFieldRow';
import ReadingsEditor from '../studio/properties/ReadingsEditor';
import ReorderList from '../studio/properties/ReorderList';
import { sensorOptions } from '../studio/properties/WidgetProperties';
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
			Object.fromEntries(entries.map((entry) => [entry.id, entry]))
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
	const update = (patch: Partial<MenuBarDraft>) => {
		const next = { ...draft!, ...patch };
		setDraft(next);
		void save(menuBarConfig(next)).catch(() => undefined);
	};
	const reset = () => {
		setOpen(null);
		save(null).then(
			(config) => setDraft(menuBarDraft(config)),
			() => undefined
		);
	};

	const problem = error && <Note tone="error">Couldn’t change the menu bar: {error}</Note>;
	if (!draft) return problem || <Note>Loading…</Note>;
	const { enabled, items, widgets } = draft;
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
			{enabled && (
				<>
					<div role="group" aria-label="Beside the icon">
						<Label>Beside the icon</Label>
						<ReadingsEditor
							only="named"
							max={MAX_MENU_BAR_ITEMS}
							value={items}
							options={sensors}
							onChange={(next) => update({ items: nameNewItems(items, next) })}
						/>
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
