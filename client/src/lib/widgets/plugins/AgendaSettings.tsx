// The Agenda plugin's settings pane (studio → Plugins → Agenda). A container (AGENTS.md §6): owns the
// form state, drives the Tauri commands via agenda-commands.ts. The ICS URL is a SECRET (a calendar's
// private address embeds a token that reads the whole calendar), so — like the HA token field — it is
// write-only: never read back. The status carries only the host of each saved calendar, and the field
// adds one. The live badge reads the `agenda.status` telemetry sample through the
// hub.
import { useEffect, useState } from 'react';
import { useTelemetryHub } from '../telemetryContext';
import { useSensor } from '../useSensor';
import {
	agendaConfigStatus,
	saveAgendaConfig,
	agendaConnect,
	agendaReconnect
} from './agenda-commands';
import { Action, Actions, Field, Input, Note } from '../../studio/kit';
import { ConnectionStatus, Feedback, SaveAction } from './settingsFeedback';
import { useHold } from '../OpensWhole';
import { useSettingsOperations } from './useSettingsOperations';

export default function AgendaSettings() {
	const hub = useTelemetryHub();
	const status = useSensor(hub, 'agenda.status');
	const statusText = status.value?.kind === 'text' ? status.value.value : null;

	const failed = useSensor(hub, 'agenda.failed').value;
	const unread = failed?.kind === 'json' && Array.isArray(failed.value) ? failed.value : [];

	const [url, setUrl] = useState(''); // write-only: adds a calendar
	const [hosts, setHosts] = useState<string[]>([]);
	const [removed, setRemoved] = useState<number[]>([]);
	const [title, setTitle] = useState('');
	const [poll, setPoll] = useState(30); // minutes (the backend stores seconds)
	const { saving, saved, error: saveError, invalidate, capture, save } = useSettingsOperations();

	const hold = useHold();
	useEffect(() => {
		let alive = true;
		const current = capture();
		const ready = hold();
		agendaConnect().catch(() => undefined);
		agendaConfigStatus()
			.then((s) => {
				if (!alive || !current()) return;
				setHosts(s.hosts);
				setTitle(s.title || '');
				setPoll(Math.round((s.pollSeconds || 1800) / 60));
			})
			.catch(() => undefined)
			.finally(ready);
		return () => {
			alive = false;
		};
	}, [capture, hold]);

	const keep = hosts.map((_, index) => index).filter((index) => !removed.includes(index));
	const next = url.trim();
	const valid = next === '' ? hosts.length > 0 : /^(https?|webcal):\/\/\S+$/i.test(next);
	const dirtied = invalidate;

	const onSave = async () => {
		/* v8 ignore next -- the only Save control is disabled for invalid or in-flight submissions. */
		if (!valid || saving) return;
		let now: string[] = [];
		await save(
			async () => {
				await saveAgendaConfig({ url: next, keep, title, pollSeconds: Math.max(5, poll) * 60 });
				await agendaReconnect();
				now = (await agendaConfigStatus()).hosts;
			},
			() => {
				setHosts(now);
				setRemoved([]);
				setUrl('');
			}
		);
	};
	return (
		<>
			<ConnectionStatus raw={statusText} />
			{keep.map((index) => (
				<Field
					key={index}
					label={hosts[index] || 'Calendar'}
					help={unread.includes(index) ? 'Could not be read last time.' : undefined}
				>
					<Action
						tone="quiet"
						aria-label={`Remove calendar ${index + 1}`}
						onClick={() => {
							setRemoved([...removed, index]);
							dirtied();
						}}
					>
						Remove
					</Action>
				</Field>
			))}
			<Field
				label="Add a calendar"
				help="The private iCal (ICS) address from your calendar. https:// and webcal:// both work."
			>
				<Input
					type="password"
					inputMode="url"
					autoComplete="off"
					placeholder="https://…/basic.ics"
					value={url}
					aria-invalid={url !== '' && !valid}
					onChange={(e) => {
						setUrl(e.currentTarget.value);
						dirtied();
					}}
				/>
			</Field>
			{url !== '' && !valid && (
				<Note tone="error">Enter an https:// or webcal:// calendar address.</Note>
			)}
			<Field label="Title">
				<Input
					placeholder="Agenda"
					value={title}
					onChange={(e) => {
						setTitle(e.currentTarget.value);
						dirtied();
					}}
				/>
			</Field>
			<Field label="Refresh, minutes">
				<Input
					type="number"
					min={5}
					max={360}
					value={poll}
					onChange={(e) => {
						setPoll(Number(e.currentTarget.value));
						dirtied();
					}}
				/>
			</Field>
			<Actions>
				<SaveAction saving={saving} disabled={!valid || saving} onClick={onSave} />
			</Actions>
			<Feedback saved={saved} error={saveError} />
		</>
	);
}
