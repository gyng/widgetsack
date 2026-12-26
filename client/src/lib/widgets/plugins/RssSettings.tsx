// The RSS plugin's settings pane (studio → Plugins → RSS). A container (AGENTS.md §6): owns the form
// state, drives the Tauri commands via rss-commands.ts. Public feeds, nothing secret. The live badge
// reads the `rss.status` telemetry sample through the hub, the same path meters use.
import { useEffect, useState } from 'react';
import { useTelemetryHub } from '../telemetryContext';
import { useSensor } from '../useSensor';
import { rssConfigStatus, saveRssConfig, rssConnect, rssReconnect } from './rss-commands';
import { Actions, Field, Input, Note, TextArea } from '../../studio/kit';
import { ConnectionStatus, Feedback, SaveAction } from './settingsFeedback';
import { useHold } from '../OpensWhole';
import { useSettingsOperations } from './useSettingsOperations';

export default function RssSettings() {
	const hub = useTelemetryHub();
	const status = useSensor(hub, 'rss.status');
	const statusText = status.value?.kind === 'text' ? status.value.value : null;

	const [url, setUrl] = useState('');
	const [title, setTitle] = useState('');
	const [count, setCount] = useState(8);
	const [poll, setPoll] = useState(15); // minutes (the backend stores seconds)
	const { saving, saved, error: saveError, invalidate, capture, save } = useSettingsOperations();

	const hold = useHold();
	useEffect(() => {
		let alive = true;
		const current = capture();
		const ready = hold();
		rssConnect().catch(() => undefined);
		rssConfigStatus()
			.then((s) => {
				if (!alive || !current()) return;
				setUrl(s.url || '');
				setTitle(s.title || '');
				setCount(s.count || 8);
				setPoll(Math.round((s.pollSeconds || 900) / 60));
			})
			.catch(() => undefined)
			.finally(ready);
		return () => {
			alive = false;
		};
	}, [capture, hold]);

	const urls = url.trim().split(/\s+/);
	const valid = urls.every((one) => /^https?:\/\//i.test(one));
	const dirtied = invalidate;

	const onSave = async () => {
		/* v8 ignore next -- the only Save control is disabled for invalid or in-flight submissions. */
		if (!valid || saving) return;
		await save(async () => {
			await saveRssConfig({
				url: urls.join('\n'),
				count: Math.max(1, Math.min(30, count)),
				title,
				pollSeconds: Math.max(5, poll) * 60
			});
			await rssReconnect();
		});
	};
	return (
		<>
			<ConnectionStatus raw={statusText} />
			<Field label="Feeds, one address on each line" stack>
				<TextArea
					rows={3}
					inputMode="url"
					placeholder="https://example.com/feed.xml"
					value={url}
					aria-invalid={url !== '' && !valid}
					onChange={(e) => {
						setUrl(e.currentTarget.value);
						dirtied();
					}}
				/>
			</Field>
			{url !== '' && !valid && (
				<Note tone="error">Start each address with https:// or http://.</Note>
			)}
			<Field label="Title">
				<Input
					placeholder="Headlines"
					value={title}
					onChange={(e) => {
						setTitle(e.currentTarget.value);
						dirtied();
					}}
				/>
			</Field>
			<Field label="Headlines">
				<Input
					type="number"
					min={1}
					max={30}
					value={count}
					onChange={(e) => {
						setCount(Number(e.currentTarget.value));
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
