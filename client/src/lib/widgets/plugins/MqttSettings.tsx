// The MQTT plugin's settings pane (studio → Plugins → MQTT). A container (AGENTS.md §6): owns the
// broker-config form and drives the Tauri commands via mqtt-commands.ts; the password is write-only
// (a blank save keeps the saved one). The live badge reads the `mqtt.status` telemetry sample
// through the hub. Below the form, a browser
// lists seen + discovered topics with copy-id, the bindable `mqtt.<topic>` sensor reference.
import { useEffect, useState } from 'react';
import { useTelemetryHub } from '../telemetryContext';
import { useSensor } from '../useSensor';
import { mqttConfigStatus, mqttConnect, mqttReconnect, saveMqttConfig } from './mqtt-commands';
import { refreshMqttCatalog } from './mqtt-source';
import type { MqttCatalogEntry } from './mqtt-types';
import TokenListField from './TokenListField';
import { Action, Actions, Field, Input, Note, Switch } from '../../studio/kit';
import { CopyLine, Lines, SubSection } from '../settingsRows';
import { ConnectionStatus, Feedback, SaveAction } from './settingsFeedback';
import { useHold } from '../OpensWhole';
import { useSettingsOperations } from './useSettingsOperations';

// Split on newline only — MQTT topic names may legitimately contain commas (unlike stock tickers).
const parseTopics = (text: string): string[] =>
	text
		.split('\n')
		.map((t) => t.trim())
		.filter(Boolean);

export default function MqttSettings() {
	const hub = useTelemetryHub();
	const status = useSensor(hub, 'mqtt.status');
	const statusText = status.value?.kind === 'text' ? status.value.value : null;

	const [host, setHost] = useState('');
	const [port, setPort] = useState(1883);
	const [username, setUsername] = useState('');
	const [password, setPassword] = useState('');
	const [clientId, setClientId] = useState('');
	const [topics, setTopics] = useState<string[]>([]);
	const [tls, setTls] = useState(false);
	const [insecure, setInsecure] = useState(false);
	const [discovery, setDiscovery] = useState(false);
	const [configured, setConfigured] = useState(false);
	const { saving, saved, error: saveError, invalidate, capture, save } = useSettingsOperations();
	const [entries, setEntries] = useState<MqttCatalogEntry[]>([]);
	const [refreshing, setRefreshing] = useState(false);

	const hold = useHold();
	useEffect(() => {
		let alive = true;
		const current = capture();
		const ready = hold();
		mqttConnect().catch(() => undefined);
		mqttConfigStatus()
			.then((s) => {
				if (!alive || !current()) return;
				setHost(s.host);
				setPort(s.port);
				setUsername(s.username);
				setClientId(s.client_id);
				setTopics(s.topics);
				setTls(s.tls);
				setInsecure(s.insecure);
				setDiscovery(s.discovery);
				setConfigured(s.configured);
			})
			.catch(() => undefined)
			.finally(ready);
		refreshMqttCatalog().then((list) => {
			if (alive) setEntries(list);
		});
		return () => {
			alive = false;
		};
	}, [capture, hold]);

	const dirtied = invalidate;
	const canSubmit = host.trim().length > 0 && !saving;

	const onSave = async () => {
		/* v8 ignore next -- the only Save control is disabled for invalid or in-flight submissions. */
		if (!canSubmit) return;
		await save(
			async () => {
				await saveMqttConfig({
					host: host.trim(),
					port,
					username: username.trim(),
					password,
					clientId: clientId.trim(),
					topics,
					tls,
					insecure,
					discovery
				});
				await mqttReconnect();
				return refreshMqttCatalog();
			},
			(entries) => {
				setConfigured(true);
				setPassword('');
				setEntries(entries);
			}
		);
	};
	const onRefresh = async () => {
		setRefreshing(true);
		try {
			setEntries(await refreshMqttCatalog());
		} finally {
			setRefreshing(false);
		}
	};

	return (
		<>
			<ConnectionStatus raw={statusText} />
			<Field label="Host">
				<Input
					placeholder="192.168.1.10 or broker.local"
					value={host}
					onChange={(e) => {
						setHost(e.currentTarget.value);
						dirtied();
					}}
				/>
			</Field>
			<Field label="Port">
				<Input
					type="number"
					min={1}
					max={65535}
					value={port}
					onChange={(e) => {
						setPort(Number(e.currentTarget.value) || 1883);
						dirtied();
					}}
				/>
			</Field>
			<Field label="Username">
				<Input
					autoComplete="off"
					placeholder="Optional"
					value={username}
					onChange={(e) => {
						setUsername(e.currentTarget.value);
						dirtied();
					}}
				/>
			</Field>
			<Field label="Password">
				<Input
					type="password"
					autoComplete="off"
					placeholder={configured ? 'Saved. Leave blank to keep' : 'Optional'}
					value={password}
					onChange={(e) => {
						setPassword(e.currentTarget.value);
						dirtied();
					}}
				/>
			</Field>
			<TokenListField
				label="Topics"
				values={topics}
				onChange={(next) => {
					setTopics(next);
					dirtied();
				}}
				parse={parseTopics}
				placeholder="zigbee2mqtt/# or tasmota/+/SENSOR"
				listLabel="Subscribed topics"
			/>
			<SubSection title="Advanced" meta={insecure ? 'certificate checks off' : undefined}>
				<Field label="Use TLS" help="The port is usually 8883.">
					<Switch
						checked={tls}
						onChange={(e) => {
							setTls(e.currentTarget.checked);
							dirtied();
						}}
					/>
				</Field>
				<Field
					label="Find Home Assistant devices"
					help="Subscribes to topics announced through MQTT discovery."
				>
					<Switch
						checked={discovery}
						onChange={(e) => {
							setDiscovery(e.currentTarget.checked);
							dirtied();
						}}
					/>
				</Field>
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
						Certificate and hostname checks are off. Use this only for a trusted LAN broker.
					</Note>
				)}
				<Field label="Client ID">
					<Input
						placeholder="Automatic"
						value={clientId}
						onChange={(e) => {
							setClientId(e.currentTarget.value);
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
			</Actions>
			<Feedback saved={saved} error={saveError} />
			<SubSection title="Received topics" meta={entries.length || undefined}>
				<div className="st-prose">
					{entries.length ? (
						<Lines aria-label="MQTT topics" scroll>
							{entries.map((e) => (
								<CopyLine
									key={e.topic}
									id={e.id}
									name={e.label ?? e.topic}
									meta={e.label ? e.topic : undefined}
								/>
							))}
						</Lines>
					) : (
						<Note>Topics appear here as messages arrive.</Note>
					)}
					<Note>
						Click a topic to copy its sensor ID. For a JSON message, add the field name:{' '}
						<code>mqtt.&lt;topic&gt;.&lt;field&gt;</code>.
					</Note>
				</div>
				<Actions>
					<Action tone="quiet" onClick={onRefresh} disabled={refreshing}>
						{refreshing ? 'Refreshing…' : 'Refresh'}
					</Action>
				</Actions>
			</SubSection>
		</>
	);
}
