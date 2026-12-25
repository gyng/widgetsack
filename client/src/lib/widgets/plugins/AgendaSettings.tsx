// The Agenda plugin's settings pane (studio → Plugins → Agenda). A container (AGENTS.md §6): owns the
// form state, drives the Tauri commands via agenda-commands.ts. The ICS URL is a SECRET (a calendar's
// private address embeds a token that reads the whole calendar), so — like the HA token field — it is
// write-only: never read back (the status carries only the saved host), and a blank field on save
// means "keep the saved one". The live badge reads the `agenda.status` telemetry sample through the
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
import { Actions, Field, Input, Note } from '../../studio/kit';
import { ConnectionStatus, Feedback, SaveAction } from './settingsFeedback';
import { useHold } from '../OpensWhole';
import { useSettingsOperations } from './useSettingsOperations';

/** The hostname of a feed URL for the "saved" placeholder ('' when it doesn't parse). Pure. */
export function hostOf(url: string): string {
	try {
		return new URL(url.replace(/^webcal:\/\//i, 'https://')).hostname;
	} catch {
		return '';
	}
}

export default function AgendaSettings() {
	const hub = useTelemetryHub();
	const status = useSensor(hub, 'agenda.status');
	const statusText = status.value?.kind === 'text' ? status.value.value : null;

	const [url, setUrl] = useState(''); // write-only: blank = keep the saved feed
	const [savedHost, setSavedHost] = useState('');
	const [title, setTitle] = useState('');
	const [poll, setPoll] = useState(30); // minutes (the backend stores seconds)
	const [configured, setConfigured] = useState(false);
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
				setSavedHost(s.host || '');
				setTitle(s.title || '');
				setPoll(Math.round((s.pollSeconds || 1800) / 60));
				setConfigured(s.configured);
			})
			.catch(() => undefined)
			.finally(ready);
		return () => {
			alive = false;
		};
	}, [capture, hold]);

	// A blank URL is valid only when a feed is already saved (it means "keep it").
	const valid = url.trim() === '' ? configured : /^(https?|webcal):\/\//i.test(url.trim());
	const dirtied = invalidate;

	const onSave = async () => {
		/* v8 ignore next -- the only Save control is disabled for invalid or in-flight submissions. */
		if (!valid || saving) return;
		const next = url.trim();
		await save(
			async () => {
				await saveAgendaConfig({ url: next, title, pollSeconds: Math.max(5, poll) * 60 });
				await agendaReconnect();
			},
			() => {
				if (next) {
					setSavedHost(hostOf(next));
					setUrl('');
				}
				setConfigured(true);
			}
		);
	};
	return (
		<>
			<ConnectionStatus raw={statusText} />
			<Field
				label="Calendar address"
				help="The private iCal (ICS) address from your calendar. https:// and webcal:// both work."
			>
				<Input
					type="password"
					inputMode="url"
					autoComplete="off"
					placeholder={
						configured
							? `Saved${savedHost ? ` (${savedHost})` : ''}. Leave blank to keep`
							: 'https://…/basic.ics'
					}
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
