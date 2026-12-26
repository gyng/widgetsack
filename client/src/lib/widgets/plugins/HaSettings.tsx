// The Home Assistant plugin's settings pane (studio → Plugins → Home Assistant). A container
// (AGENTS.md §6): it owns the form state and drives the Tauri commands via ha-commands.ts; the
// token is write-only (never read back — the bridge omits it), so a blank token on save/test means
// "keep the saved one". The live connection badge reads the existing `ha.status` telemetry sample
// through the hub, the same path meters use. Phase 1: connection config + Test + status; the entity
// browser (Phase 2) mounts below this.
import { useEffect, useMemo, useState } from 'react';
import { errorText } from '../../core/errorText';
import { useTelemetryHub } from '../telemetryContext';
import { useSensor } from '../useSensor';
import { useStore } from '../../../stores/createStore';
import { isExposed, normalizeExposed, toggleExposed } from '../../core/haExposed';
import { buildRegistryTree, type HaRegistry, type LiveState } from '../../core/haRegistry';
import { copyToClipboard } from '../../overlay';
import {
	haConfigStatus,
	haConnect,
	haReconnect,
	haRegistrySnapshot,
	haTestConnection,
	saveHaConfig
} from './ha-commands';
import { haExposedStore } from './ha-exposed-store';
import { refreshHaCatalog } from './ha-source';
import type { HaEntity } from './ha-types';
import { Action, Actions, Field, Input, Label, Loading, Note, Switch } from '../../studio/kit';
import { Line, Lines, SubSection } from '../settingsRows';
import { ConnectionStatus, Feedback, SaveAction, type TestState } from './settingsFeedback';
import { useHold } from '../OpensWhole';
import { useSettingsOperations } from './useSettingsOperations';

export default function HaSettings() {
	// Live connection state from the `ha.status` text sample (connecting/connected/error/…).
	const hub = useTelemetryHub();
	const status = useSensor(hub, 'ha.status');
	const statusText = status.value?.kind === 'text' ? status.value.value : null;

	const [url, setUrl] = useState('');
	const [token, setToken] = useState('');
	const [insecure, setInsecure] = useState(false);
	const [basePath, setBasePath] = useState('');
	const [configured, setConfigured] = useState(false);
	const {
		saving,
		saved,
		error: saveError,
		invalidate,
		capture,
		save,
		latest
	} = useSettingsOperations();
	const [test, setTest] = useState<TestState>({ kind: 'idle' });
	const [testing, setTesting] = useState(false);

	// Entity browser state: the fetched entities, a search filter, and the (persisted) exposed
	// allowlist of `ha.<entity_id>` ids that curate the inspector dropdown.
	const [entities, setEntities] = useState<HaEntity[]>([]);
	const [query, setQuery] = useState('');
	const [refreshing, setRefreshing] = useState(false);
	const exposed = useStore(haExposedStore);

	const hold = useHold();
	// On mount: ensure the WS task runs in this (studio) window so the live badge populates even
	// when no HA widget is on the studio's own layout (idempotent), prefill the form from the
	// non-secret status, and load the entity catalog. The token field stays blank — never returned.
	useEffect(() => {
		let alive = true;
		const current = capture();
		const ready = hold();
		haConnect().catch(() => undefined);
		haConfigStatus()
			.then((s) => {
				if (!alive || !current()) return;
				setUrl(s.url ?? '');
				setInsecure(s.insecure);
				setBasePath(s.base_path);
				setConfigured(s.configured);
			})
			.catch(() => undefined)
			.finally(ready);
		refreshHaCatalog().then((list) => {
			if (alive) setEntities(list);
		});
		return () => {
			alive = false;
		};
	}, [capture, hold]);

	// Area > device > entity grouping (Phase 3): lazily fetched registry snapshot + the pure tree.
	const [groupByArea, setGroupByArea] = useState(false);
	const [registry, setRegistry] = useState<HaRegistry | null>(null);
	const [areasFailed, setAreasFailed] = useState(false);

	const onRefreshEntities = async () => {
		setRefreshing(true);
		setAreasFailed(false);
		setRegistry(null); // force the grouped view to refetch the registry too
		try {
			setEntities(await refreshHaCatalog());
		} finally {
			setRefreshing(false);
		}
	};

	// Fetch the registry the first time grouping is turned on (or after a Refresh cleared it).
	useEffect(() => {
		if (!groupByArea || registry || areasFailed) return;
		let alive = true;
		haRegistrySnapshot()
			.then((r) => {
				if (alive) setRegistry(r);
			})
			.catch(() => {
				if (alive) setAreasFailed(true);
			});
		return () => {
			alive = false;
		};
	}, [groupByArea, registry, areasFailed]);

	const filtered = useMemo(() => {
		const q = query.trim().toLowerCase();
		if (!q) return entities;
		return entities.filter(
			(e) =>
				e.entity_id.toLowerCase().includes(q) || (e.friendly_name ?? '').toLowerCase().includes(q)
		);
	}, [entities, query]);

	// Live values keyed by entity_id, so the tree can show state/unit + apply name precedence.
	const liveMap = useMemo<Record<string, LiveState>>(() => {
		const m: Record<string, LiveState> = {};
		for (const e of entities)
			m[e.entity_id] = { state: e.state, friendly_name: e.friendly_name, unit: e.unit };
		return m;
	}, [entities]);

	const tree = useMemo(
		() => (registry ? buildRegistryTree(registry, liveMap) : []),
		[registry, liveMap]
	);

	// Apply the search to the grouped tree too, dropping empty devices/areas.
	const treeFiltered = useMemo(() => {
		const q = query.trim().toLowerCase();
		if (!q) return tree;
		const match = (e: { name: string; entityId: string }) =>
			e.name.toLowerCase().includes(q) || e.entityId.toLowerCase().includes(q);
		return tree
			.map((a) => ({
				...a,
				devices: a.devices
					.map((d) => ({ ...d, entities: d.entities.filter(match) }))
					.filter((d) => d.entities.length),
				looseEntities: a.looseEntities.filter(match)
			}))
			.filter((a) => a.devices.length || a.looseEntities.length);
	}, [tree, query]);

	// The sensor ids currently SHOWN (flat list or grouped tree, after the search filter) — what the
	// bulk expose/clear actions operate on, so they respect a filter ("expose every light.*").
	const visibleSensorIds = useMemo(() => {
		if (groupByArea) {
			const ids: string[] = [];
			for (const a of treeFiltered) {
				for (const d of a.devices) for (const e of d.entities) ids.push(e.sensorId);
				for (const e of a.looseEntities) ids.push(e.sensorId);
			}
			return ids;
		}
		return filtered.map((e) => `ha.${e.entity_id}`);
	}, [groupByArea, treeFiltered, filtered]);
	const visibleExposedCount = useMemo(
		() => visibleSensorIds.reduce((n, id) => (exposed.includes(id) ? n + 1 : n), 0),
		[visibleSensorIds, exposed]
	);
	const exposeAllVisible = () =>
		haExposedStore.update((cur) => normalizeExposed([...cur, ...visibleSensorIds]));
	const clearVisibleExposed = () => {
		const vis = new Set(visibleSensorIds);
		haExposedStore.update((cur) => cur.filter((id) => !vis.has(id)));
	};

	// One entity row, shared by the flat list and the grouped tree (expose toggle + copy id).
	const entityRow = (
		sensorId: string,
		entityId: string,
		name: string,
		state: string,
		unit?: string
	) => (
		<Line
			key={entityId}
			name={name}
			title={entityId}
			meta={`${state}${unit ? ` ${unit}` : ''}`}
			actions={
				<Action
					aria-label={`Copy sensor id ${sensorId}`}
					title={`Copy ${sensorId}`}
					onClick={() => void copyToClipboard(sensorId)}
				>
					Copy ID
				</Action>
			}
			end={
				<Switch
					checked={isExposed(exposed, sensorId)}
					onChange={() => haExposedStore.update((cur) => toggleExposed(cur, sensorId))}
					aria-label={`Expose ${name}`}
				/>
			}
		/>
	);

	// Any edit invalidates the "Saved"/test feedback.
	const dirtied = () => {
		invalidate();
		setTest({ kind: 'idle' });
		setTesting(false);
	};

	const canSubmit = url.trim().length > 0 && !saving;

	const onSave = async () => {
		/* v8 ignore next -- the only Save control is disabled for invalid or in-flight submissions. */
		if (!canSubmit) return;
		setTest({ kind: 'idle' });
		setTesting(false);
		await save(
			async () => {
				await saveHaConfig(url.trim(), token, insecure, basePath.trim());
				await haReconnect();
			},
			() => {
				setConfigured(true);
				setToken('');
			}
		);
	};
	const onTest = async () => {
		setTest({ kind: 'idle' });
		setTesting(true);
		await latest(
			'test',
			() => haTestConnection(url.trim(), token, insecure, basePath.trim()),
			(r) => {
				setTesting(false);
				setTest({
					kind: 'ok',
					msg: r.ha_version ? `Connected to Home Assistant ${r.ha_version}` : 'Connected'
				});
			},
			(err) => {
				setTesting(false);
				setTest({ kind: 'err', msg: errorText(err) });
			}
		);
	};
	return (
		<>
			<ConnectionStatus raw={statusText} />
			<Field label="Address">
				<Input
					inputMode="url"
					placeholder="http://homeassistant.local:8123"
					value={url}
					onChange={(e) => {
						setUrl(e.currentTarget.value);
						dirtied();
					}}
				/>
			</Field>
			<Field
				label="Access token"
				help="Create a long-lived token in Home Assistant, in your profile under Security."
			>
				<Input
					type="password"
					autoComplete="off"
					placeholder={configured ? 'Saved. Leave blank to keep' : undefined}
					value={token}
					onChange={(e) => {
						setToken(e.currentTarget.value);
						dirtied();
					}}
				/>
			</Field>
			<SubSection title="Advanced" meta={insecure ? 'certificate checks off' : undefined}>
				<Field label="Allow self-signed certificate">
					<Switch
						checked={insecure}
						onChange={(e) => {
							setInsecure(e.currentTarget.checked);
							dirtied();
						}}
					/>
				</Field>
				{insecure && (
					<Note tone="error">
						Certificate and hostname checks are off. Use this only for a trusted server on your LAN.
					</Note>
				)}
				<Field label="Proxy subpath" help="Only if your proxy forwards the prefix. Most strip it.">
					<Input
						placeholder="/homeassistant"
						value={basePath}
						onChange={(e) => {
							setBasePath(e.currentTarget.value);
							dirtied();
						}}
					/>
				</Field>
			</SubSection>
			<Actions>
				<SaveAction
					label="Connect"
					busyLabel="Connecting…"
					saving={saving}
					disabled={!canSubmit}
					onClick={onSave}
				/>
				<Action
					tone="quiet"
					onClick={onTest}
					disabled={url.trim().length === 0}
					aria-busy={testing}
				>
					{testing ? 'Testing…' : 'Test'}
				</Action>
			</Actions>
			<Feedback saved={saved} error={saveError} test={test} />

			<SubSection title="Entities" meta={entities.length}>
				<Note>Turn on the ones to offer in the sensor picker. With none on, it offers all.</Note>
				<Field label="Filter">
					<Input
						type="search"
						value={query}
						onChange={(e) => setQuery(e.currentTarget.value)}
						aria-label="Filter entities"
					/>
				</Field>
				<Field label="Group by area">
					<Switch checked={groupByArea} onChange={(e) => setGroupByArea(e.currentTarget.checked)} />
				</Field>
				{groupByArea ? (
					treeFiltered.length ? (
						<div aria-label="Home Assistant entities by area" role="group">
							{treeFiltered.map((area) => (
								<div key={area.areaId ?? '__none__'}>
									<Label>{area.name}</Label>
									{area.devices.map((d) => (
										<div key={d.id}>
											<Note>{d.name}</Note>
											<Lines>
												{d.entities.map((e) =>
													entityRow(e.sensorId, e.entityId, e.name, e.state ?? '', e.unit)
												)}
											</Lines>
										</div>
									))}
									{area.looseEntities.length ? (
										<Lines>
											{area.looseEntities.map((e) =>
												entityRow(e.sensorId, e.entityId, e.name, e.state ?? '', e.unit)
											)}
										</Lines>
									) : null}
								</div>
							))}
						</div>
					) : (
						<>
							{registry && <Note>No entities match the filter.</Note>}
							{!registry && !areasFailed && <Loading>areas</Loading>}
							{areasFailed && (
								<>
									<Note tone="error">Couldn’t read the areas from Home Assistant.</Note>
									<Action onClick={() => setAreasFailed(false)}>Try again</Action>
								</>
							)}
						</>
					)
				) : filtered.length ? (
					<Lines aria-label="Home Assistant entities" scroll>
						{filtered.map((e) =>
							entityRow(
								`ha.${e.entity_id}`,
								e.entity_id,
								e.friendly_name ?? e.entity_id,
								e.state,
								e.unit
							)
						)}
					</Lines>
				) : (
					<Note>
						{entities.length
							? 'No entities match the filter.'
							: 'No entities. Connect to Home Assistant, then refresh.'}
					</Note>
				)}
				<Actions>
					{entities.length > 0 && (
						<>
							<Action
								onClick={exposeAllVisible}
								disabled={
									visibleSensorIds.length === 0 || visibleExposedCount === visibleSensorIds.length
								}
							>
								{query.trim() ? 'Turn on shown' : 'Turn on all'}
							</Action>
							<Action onClick={clearVisibleExposed} disabled={visibleExposedCount === 0}>
								{query.trim() ? 'Turn off shown' : 'Turn off all'}
							</Action>
						</>
					)}
					<Action tone="quiet" onClick={onRefreshEntities} disabled={refreshing}>
						{refreshing ? 'Refreshing…' : 'Refresh'}
					</Action>
				</Actions>
			</SubSection>
		</>
	);
}
