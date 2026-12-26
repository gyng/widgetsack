// The Plugins page: one row per plugin (name, live status) that opens in place to its settings, then
// the installed packages. The plugin opened last is Studio state (it survives page switches).
// Lazy-loaded like the other studio panels, so the overlay never fetches it.
import { t } from '../core/i18n';
import { useEffect, useId, useState } from 'react';
import { useStore } from '../../stores/createStore';
import type { TelemetryHub } from '../core/telemetry';
import { statusDotFrom, type Plugin } from './plugin';
import { pluginLoadErrors } from './plugins';
import {
	checkPackageUpdate,
	enabledPackages,
	installPackage,
	packagesStore,
	removePackage,
	togglePackage,
	updatePackage,
	type PackageRow
} from './plugins/packages';
import ErrorBoundary from './ErrorBoundary';
import OpensWhole from './OpensWhole';
import SensorList from './SensorList';
import { useSensor } from './useSensor';
import { Action, Field, Head, Input, Label, Note, Switch } from '../studio/kit';
import { Fact, Line, Lines, PageSection, useOpenSection } from './settingsRows';

type Props = {
	hub: TelemetryHub;
	plugins: Plugin[];
	selectedId: string | null;
	onSelect: (id: string) => void;
};

// What a package row says under its name: what it holds and where it came from.
function packageSubtext(row: PackageRow): string {
	const parts: string[] = [];
	if (row.templates) parts.push(`${row.templates} template${row.templates === 1 ? '' : 's'}`);
	if (row.themeName) parts.push(t('theme {0}', row.themeName));
	if (row.sensors) parts.push(`${row.sensors} sensor${row.sensors === 1 ? '' : 's'}`);
	if (!parts.length) parts.push(t('Empty'));
	if (row.hosts.length) parts.push(t('uses {0}', row.hosts.join(', ')));
	if (row.installedFrom) parts.push(t('from {0}', row.installedFrom));
	return parts.join(', ');
}

// The per-row state of the manual update-check flow (local to the row — closing the panel resets
// it, which is fine for an on-demand check).
type UpdateState =
	| { kind: 'idle' }
	| { kind: 'busy'; label: string }
	| { kind: 'current' }
	| { kind: 'update'; current: string; latest: string }
	| { kind: 'error'; message: string };

// One third-party package: an opt-in switch, what it holds, and any problem spelled out. A package
// that failed to parse can't be switched on. Rows installed from a URL can check for updates; every
// row can be removed (a hand-dropped folder is still just a directory).
function PackageItem({ row, enabled }: { row: PackageRow; enabled: boolean }) {
	const switchId = useId();
	const [update, setUpdate] = useState<UpdateState>({ kind: 'idle' });
	const busy = update.kind === 'busy';

	const onCheck = async () => {
		setUpdate({ kind: 'busy', label: 'Checking…' });
		const r = await checkPackageUpdate(row.id);
		if (!r.ok) setUpdate({ kind: 'error', message: r.error });
		else if (r.updateAvailable) setUpdate({ kind: 'update', current: r.current, latest: r.latest });
		else setUpdate({ kind: 'current' });
	};
	const onUpdate = async () => {
		setUpdate({ kind: 'busy', label: 'Updating…' });
		const r = await updatePackage(row.id);
		if (!r.ok) setUpdate({ kind: 'error', message: r.error ?? 'Update failed' });
		else setUpdate({ kind: 'idle' });
	};
	// Destructive → still a confirm(); the failure reason shows inline on the row, not in an alert.
	const onRemove = async () => {
		if (!window.confirm(`Remove the package “${row.name}”? Its folder is deleted from disk.`)) {
			return;
		}
		setUpdate({ kind: 'busy', label: 'Removing…' });
		const r = await removePackage(row.id);
		if (!r.ok) setUpdate({ kind: 'error', message: `Remove failed: ${r.error}` });
		else setUpdate({ kind: 'idle' });
	};

	return (
		<div data-package={row.id}>
			<Lines>
				<Line
					controlId={switchId}
					title={row.description}
					name={
						<>
							{row.name}
							{row.version && <span className="st-mute"> {row.version}</span>}
						</>
					}
					actions={
						<>
							{row.installedFrom && (
								<Action
									aria-label={`Check ${row.name} for updates`}
									disabled={busy}
									onClick={() => void onCheck()}
								>
									Check for updates
								</Action>
							)}
							<Action
								tone="danger"
								aria-label={`Remove ${row.name}`}
								disabled={busy}
								onClick={() => void onRemove()}
							>
								Remove
							</Action>
						</>
					}
					end={
						<Switch
							id={switchId}
							checked={enabled}
							disabled={!!row.error}
							aria-label={`Enable ${row.name}`}
							onChange={(e) =>
								// togglePackage composes the full first-enable consent message (flagged theme
								// CSS and/or network hosts, one dialog) — the panel just asks it.
								void togglePackage(row.id, e.currentTarget.checked, (message) =>
									window.confirm(message)
								)
							}
						/>
					}
				/>
			</Lines>
			{row.error ? (
				<Note tone="error">Could not load: {row.error}</Note>
			) : (
				<Note>{packageSubtext(row)}</Note>
			)}
			{enabled && row.templates > 0 && <Note>Listed under {row.name} in the Add list.</Note>}
			{row.warnings.length > 0 && <Note>Skipped: {row.warnings.join('; ')}</Note>}
			<div role="status">
				{/* Enabled, but an update/edit changed what was approved — those parts stay off until
				    the user re-runs the enable prompt. */}
				{row.pendingConsent.length > 0 && (
					<Note>
						Turn off and on again to approve what changed: {row.pendingConsent.join(', ')}
					</Note>
				)}
				{update.kind === 'busy' && <Note>{update.label}</Note>}
				{update.kind === 'current' && <Note>Up to date</Note>}
				{update.kind === 'update' && (
					<Note>
						Version {update.latest} is available. You have {update.current}.
					</Note>
				)}
			</div>
			{update.kind === 'update' && (
				<Action aria-label={`Update ${row.name}`} onClick={() => void onUpdate()}>
					Update
				</Action>
			)}
			{update.kind === 'error' && <Note tone="error">{update.message}</Note>}
		</div>
	);
}

// The inline "install a package" form: a source field (owner/repo, a github.com repo URL, or an
// https link to a plugin.json) + Install. The outcome shows right under the field — the failure
// reason, or a success line naming the package that just landed (found by diffing the discovered
// rows around the install; a re-install of an existing id falls back to the typed source).
type InstallState =
	| { kind: 'idle' }
	| { kind: 'busy' }
	| { kind: 'ok'; name: string }
	| { kind: 'error'; message: string };

function InstallPackageForm() {
	const [source, setSource] = useState('');
	const [state, setState] = useState<InstallState>({ kind: 'idle' });
	const busy = state.kind === 'busy';
	const onSubmit = async () => {
		const src = source.trim();
		if (!src) return; // Enter in an empty field
		setState({ kind: 'busy' });
		const before = new Set(packagesStore.getSnapshot().map((r) => r.id));
		const r = await installPackage(src);
		if (!r.ok) {
			setState({ kind: 'error', message: r.error ?? 'install failed' });
			return;
		}
		const added = packagesStore.getSnapshot().find((row) => !before.has(row.id));
		setState({ kind: 'ok', name: added?.name ?? src });
		setSource('');
	};
	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				void onSubmit();
			}}
		>
			<Field label="Install a package">
				<span className="st-with-action">
					<Input
						value={source}
						placeholder="owner/repo or manifest URL"
						aria-label="Package source"
						disabled={busy}
						onChange={(e) => setSource(e.currentTarget.value)}
					/>
					<Action type="submit" disabled={busy || !source.trim()}>
						{busy ? 'Installing…' : 'Install'}
					</Action>
				</span>
			</Field>
			{state.kind === 'error' && <Note tone="error">Install failed: {state.message}</Note>}
			<div role="status">
				{state.kind === 'ok' && (
					<Note tone="ok">Installed {state.name}. Turn it on below to use it.</Note>
				)}
			</div>
		</form>
	);
}

// A plugin's live status, from its declared status sensor. A component (not inline) so the useSensor
// hook count stays constant per row.
function PluginStatus({ hub, sensor }: { hub: TelemetryHub; sensor: string }) {
	const { value } = useSensor(hub, sensor);
	return statusDotFrom(value?.kind === 'text' ? value.value : null).label;
}

// What a plugin adds, for one that ships no settings of its own.
function PluginContents({ hub, plugin }: { hub: TelemetryHub; plugin: Plugin }) {
	const { sources = [], widgets = [] } = plugin;
	if (!sources.length && !widgets.length) return <Note>This plugin has no settings.</Note>;
	return (
		<>
			{sources.map((s) => {
				const ids = s.catalog?.() ?? [];
				return (
					<div key={s.id}>
						<Fact label={s.id}>
							<span className="st-mute">
								{ids.length} sensor{ids.length === 1 ? '' : 's'}
							</span>
						</Fact>
						{ids.length > 0 && <SensorList hub={hub} ids={ids} />}
					</div>
				);
			})}
			{widgets.length > 0 && (
				<>
					<Label>Widgets</Label>
					<Lines>
						{widgets.map(({ meta }) => (
							<Line
								key={meta.type}
								name={meta.label ?? meta.type}
								meta={meta.label ? meta.type : undefined}
							/>
						))}
					</Lines>
				</>
			)}
		</>
	);
}

export default function PluginsPanel({ hub, plugins, selectedId, onSelect }: Props) {
	const { root, markClicked, onShown } = useOpenSection(selectedId ?? '');
	// Opening one leaves the others open: closing one above would move the name under the pointer.
	const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
	if (selectedId && !open.has(selectedId)) setOpen(new Set([...open, selectedId]));
	useEffect(() => {
		for (const { settings } of plugins) void settings?.preload?.().catch(() => undefined);
	}, [plugins]);
	// Third-party plugin packages (plugins/<id>/plugin.json dirs) + the opt-in enabled allowlist.
	const packageRows = useStore(packagesStore);
	const enabledIds = useStore(enabledPackages);
	return (
		<div ref={root}>
			<Head title="Plugins" />
			<Label size="large">Built in</Label>
			{plugins.map((p) => {
				const Settings = p.settings;
				return (
					<PageSection
						key={p.id}
						id={p.id}
						title={p.name}
						meta={p.statusSensor && <PluginStatus hub={hub} sensor={p.statusSensor} />}
						open={open.has(p.id)}
						onToggle={(opens) => {
							markClicked(p.id);
							setOpen(new Set([...open].filter((id) => id !== p.id).concat(opens ? p.id : [])));
							if (opens) onSelect(p.id);
							else if (p.id === selectedId) onSelect('');
						}}
					>
						{/* A throwing panel degrades to an inline error, not a blank page. */}
						<ErrorBoundary label={`${p.name} settings`}>
							<OpensWhole onShown={onShown}>
								{p.description && (
									<div className="st-intro">
										<Note>{p.description}</Note>
									</div>
								)}
								{Settings ? <Settings /> : <PluginContents hub={hub} plugin={p} />}
							</OpensWhole>
						</ErrorBoundary>
					</PageSection>
				);
			})}
			{!plugins.length && <Note>No plugins.</Note>}
			{/* Plugins whose registration threw (registerBuiltinPlugins caught it): they never reach
			    pluginList, so they are listed here with the reason. */}
			{pluginLoadErrors().map((e) => (
				<Fact key={e.id} label={e.name} help={e.error}>
					<span className="st-note" data-tone="error">
						Could not load
					</span>
				</Fact>
			))}
			{/* Declarative template/theme bundles dropped into the app-config plugins/ dir. Opt-in —
			    discovered packages start disabled. */}
			<div className="st-packages">
				<Label size="large">Packages</Label>
				<InstallPackageForm />
				{packageRows.length ? (
					packageRows.map((r) => (
						<PackageItem key={r.id} row={r} enabled={enabledIds.includes(r.id)} />
					))
				) : (
					<Note>None installed. Packages add themes and widgets.</Note>
				)}
			</div>
		</div>
	);
}
