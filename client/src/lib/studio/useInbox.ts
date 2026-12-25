// Gathers what the Inbox lists (core/inbox.ts).
import { listen } from '@tauri-apps/api/event';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useStore } from '../../stores/createStore';
import { claudeNeedsKeychain, getAppPrefs, updateAsideStore, useAppUpdate } from '../appUpdate';
import { EVENTS } from '../bridge/contract';
import { loadLayoutRaw } from '../bridge/layouts';
import { loadMenuBarConfig } from '../bridge/menubar';
import { inboxItems, usedBy, usesPlugin, type InboxItem, type Saved } from '../core/inbox';
import { decodeLayoutDocument } from '../core/layoutDocument';
import type { TelemetryHub } from '../core/telemetry';
import { updateToTell } from '../core/updateNotice';
import { onMac } from '../keyNames';
import type { Plugin } from '../widgets/plugin';
import { commandApproved, onUsageRefresh } from '../widgets/plugins/ai-usage-source';
import { packagesStore } from '../widgets/plugins/packages';
import { dismissedStore, inboxWasRead } from './inboxState';

const NOTHING: Saved = { parts: [], defs: [], claudeBlocked: false };
/** Unsaved edits are written as they are made: wait for a pause, so half a command is not listed. */
const SETTLE_MS = 1000;

async function readSaved(): Promise<Saved> {
	const [layout, bar, prefs, claudeBlocked] = await Promise.all([
		loadLayoutRaw(),
		onMac ? loadMenuBarConfig().catch(() => null) : null,
		getAppPrefs(),
		onMac ? claudeNeedsKeychain().catch(() => false) : false
	]);
	// Studio says so itself, over the canvas, when the file cannot be used.
	const file = decodeLayoutDocument(layout);
	const used = file.kind === 'valid' ? file : null;
	return {
		parts: [used?.layout.monitors, bar?.enabled && [bar.items, bar.widgets], prefs.tray_widgets],
		defs: used?.library?.defs ?? [],
		claudeBlocked
	};
}

/** The text values of `ids`, in order. One that is trying again keeps what it said before. */
function useTexts(hub: TelemetryHub, ids: string[]): (string | null)[] {
	const key = ids.join(' ');
	const last = useMemo(() => new Map<string, string>(), []);
	const subscribe = useCallback(
		(changed: () => void) => {
			const stops = key ? key.split(' ').map((id) => hub.sensor(id).subscribe(changed)) : [];
			return () => stops.forEach((stop) => stop());
		},
		[hub, key]
	);
	// As one string, so that an unchanged answer is the same answer.
	const now = useSyncExternalStore(subscribe, () =>
		JSON.stringify(
			ids.map((id) => {
				const { value } = hub.sensor(id).getSnapshot();
				if (value?.kind === 'text' && value.value !== 'connecting') last.set(id, value.value);
				return last.get(id) ?? null;
			})
		)
	);
	return useMemo(() => JSON.parse(now), [now]);
}

/** `open`: the Inbox shows, so what can change unannounced is read again. */
export function useInbox(hub: TelemetryHub, plugins: Plugin[], open: boolean): InboxItem[] {
	const [saved, setSaved] = useState(NOTHING);
	useEffect(() => {
		let latest = 0;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const read = () => {
			const mine = ++latest;
			void readSaved().then((next) => {
				if (mine === latest) setSaved(next);
				inboxWasRead();
			});
		};
		read();
		const stopRefresh = onUsageRefresh(read);
		const listening = listen(EVENTS.layoutChanged, () => {
			clearTimeout(timer);
			timer = setTimeout(read, SETTLE_MS);
		});
		return () => {
			latest = -1;
			clearTimeout(timer);
			stopRefresh();
			void listening.then((stop) => stop()).catch(() => undefined);
		};
	}, [open]);

	// Only what something saved uses: asking for a sensor makes the app fetch it.
	const used = useMemo(() => usedBy(saved), [saved]);
	const connected = useMemo(
		() =>
			plugins.filter(
				({ statusSensor, widgets = [] }) =>
					statusSensor &&
					usesPlugin(
						used,
						widgets.map((widget) => widget.meta.type),
						statusSensor
					)
			),
		[plugins, used]
	);
	const states = useTexts(
		hub,
		connected.map((plugin) => plugin.statusSensor!)
	);
	const usage = useTexts(
		hub,
		used.sensors.map((source) => `ai.${source}.status`)
	);
	const packages = useStore(packagesStore);
	const update = updateToTell(useAppUpdate(), useStore(updateAsideStore));
	const dismissed = useStore(dismissedStore);
	return useMemo(
		() =>
			inboxItems({
				saved,
				claudeSettings: onMac,
				activated: commandApproved,
				packages,
				plugins: connected.map(({ id, name }, i) => ({ id, name, status: states[i] })),
				usage: Object.fromEntries(used.sensors.map((source, i) => [source, usage[i]])),
				update
			}).filter((item) => !dismissed.includes(item.id)),
		[saved, used, connected, states, usage, packages, update, dismissed]
	);
}
