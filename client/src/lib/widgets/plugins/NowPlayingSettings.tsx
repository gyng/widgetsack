// The Now Playing plugin's settings pane (studio → Plugins → Now Playing): the media apps seen now,
// the priority and ignore lists they can join, and the live `np.*` sensors. A container (reads and
// writes mediaStore); persistence rides mediaStore's localStorage subscriber.
import { useEffect, useMemo, useRef, useState } from 'react';
import { defaultState, mediaStore, type State } from '../../../stores/stores';
import { useStore } from '../../../stores/createStore';
import { filterIgnored, sortSessionsByPriority } from '../../components/NowPlaying/priority';
import {
	appendEntry,
	listEntries,
	moveEntry,
	normalizeList,
	removeAt
} from '../../components/NowPlaying/sourceList';
import {
	getMediaCapabilities,
	startMediaSource,
	type MediaCaps
} from '../../components/NowPlaying/source';
import { mediaSensorSamples } from '../../components/NowPlaying/sensors';
import type { SensorValue } from '../../core/telemetry';
import { Action, Actions, Field, Label, Note, TextArea } from '../../studio/kit';
import { CopyLine, Line, Lines, SubSection } from '../settingsRows';

const CAP_KEYS: (keyof MediaCaps)[] = [
	'play',
	'pause',
	'playpause',
	'stop',
	'next',
	'previous',
	'shuffle',
	'repeat',
	'seek'
];

// Format a live sensor value for the read-out (text as-is, scalar tidied). '—' for empty/idle.
function fmtSensorValue(v: SensorValue): string {
	if (v.kind === 'text') return v.value || '—';
	/* v8 ignore else -- mediaSensorSamples emits only text and scalar values. */
	if (v.kind === 'scalar') return Number.isInteger(v.value) ? String(v.value) : v.value.toFixed(1);
	/* v8 ignore next -- mediaSensorSamples emits only text and scalar values. */
	return '—';
}

export default function NowPlayingSettings() {
	// Ensure the media feed is running in this (studio) window so detected sources + live values
	// populate even when no now-playing widget is on the studio's own layout. Idempotent.
	useEffect(() => {
		void startMediaSource();
	}, []);

	const state = useStore(mediaStore);
	const set = (patch: Partial<State>) => mediaStore.update((s) => ({ ...s, ...patch }));

	// The session the widget would actually show (same selection the widget + np-source use).
	const current = useMemo(
		() =>
			sortSessionsByPriority(
				filterIgnored(state.sessions, state.ignoreList),
				state.sourcePriority
			).at(0),
		[state.sessions, state.ignoreList, state.sourcePriority]
	);

	// The active session's np.* values — the SAME derivation the bridge ingests, so this table is
	// both the live read-out and the documentation of what each sensor emits (ts irrelevant here).
	const sensorRows = useMemo(() => mediaSensorSamples(current, 0), [current]);

	const priorityEntries = useMemo(() => listEntries(state.sourcePriority), [state.sourcePriority]);
	const ignoreEntries = useMemo(() => listEntries(state.ignoreList), [state.ignoreList]);

	// Lowercased ids of sources detected right now — used to flag which list entries are currently
	// active (an inactive entry is one whose process isn't running; edit those via the text fallback).
	const detectedLower = useMemo(
		() =>
			Object.values(state.sessions)
				.map((r) => (r?.source ?? '').toLowerCase())
				.filter(Boolean),
		[state.sessions]
	);
	const entryActive = (entry: string) => detectedLower.some((s) => s.includes(entry.toLowerCase()));

	const ignoreTerms = useMemo(() => ignoreEntries.map((t) => t.toLowerCase()), [ignoreEntries]);

	// Distinct detected sources, alphabetical with ignored ones grouped last (the quick-add helper).
	const detected = useMemo(() => {
		const sources = new Set<string>();
		for (const rec of Object.values(state.sessions)) {
			if (rec?.source) sources.add(rec.source);
		}
		const off = (s: string) => ignoreTerms.some((t) => s.toLowerCase().includes(t));
		return Array.from(sources, (source) => ({ source, off: off(source) })).sort(
			(a, b) => Number(a.off) - Number(b.off) || a.source.localeCompare(b.source)
		);
	}, [state.sessions, ignoreTerms]);

	// Drag-to-reorder the priority list (mouse); ↑/↓ buttons give the keyboard-accessible path.
	const dragIndex = useRef<number | null>(null);
	const dropPriority = (to: number) => {
		const from = dragIndex.current;
		dragIndex.current = null;
		if (from === null || from === to) return;
		set({ sourcePriority: moveEntry(state.sourcePriority, from, to) });
	};

	// Which transport controls the active session supports (null off-Windows / no session / in tests).
	const [caps, setCaps] = useState<MediaCaps | null>(null);
	useEffect(() => {
		let alive = true;
		getMediaCapabilities(current?.source).then((c) => {
			if (alive) setCaps(c);
		});
		return () => {
			alive = false;
		};
	}, [current?.source]);

	// Two-step reset (no window.confirm): first click arms for 3s, a second click within commits.
	const [armed, setArmed] = useState(false);
	const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	useEffect(
		() => () => {
			if (armTimer.current) clearTimeout(armTimer.current);
		},
		[]
	);
	const onReset = () => {
		if (!armed) {
			setArmed(true);
			armTimer.current = setTimeout(() => setArmed(false), 3000);
			return;
		}
		clearTimeout(armTimer.current!);
		setArmed(false);
		// Keep the live sessions; restore only the saved settings.
		mediaStore.update((s) => ({ ...defaultState, sessions: s.sessions }));
	};

	const controls = (on: boolean) => CAP_KEYS.filter((k) => caps?.[k] === on).join(', ');

	return (
		<>
			<div aria-live="polite" aria-atomic="true">
				<Note>
					{current?.source
						? `Showing ${current.source}`
						: 'Nothing is playing. Apps appear here when they play something.'}
				</Note>
			</div>

			{detected.length > 0 && (
				<>
					<Label>Apps</Label>
					<Lines aria-label="Detected media sources">
						{detected.map((d) => (
							<Line
								key={d.source}
								name={d.source}
								title={d.source}
								meta={d.off ? 'Ignored' : d.source === current?.source ? 'Showing' : undefined}
								actions={
									<>
										<Action
											aria-label={`Add ${d.source} to the priority list`}
											onClick={() =>
												set({ sourcePriority: appendEntry(state.sourcePriority, d.source) })
											}
										>
											Prefer
										</Action>
										<Action
											aria-label={`Add ${d.source} to the ignore list`}
											disabled={d.off}
											onClick={() => set({ ignoreList: appendEntry(state.ignoreList, d.source) })}
										>
											Ignore
										</Action>
									</>
								}
							/>
						))}
					</Lines>
				</>
			)}

			<Label>Priority</Label>
			{priorityEntries.length ? (
				<Lines aria-label="Source priority order">
					{priorityEntries.map((entry, i) => (
						<Line
							key={`${i}-${entry}`}
							name={entry}
							title={`${entry}. Drag to reorder`}
							meta={entryActive(entry) ? 'Running' : undefined}
							draggable
							onDragStart={() => {
								dragIndex.current = i;
							}}
							onDragOver={(e) => e.preventDefault()}
							onDrop={() => dropPriority(i)}
							onDragEnd={() => {
								dragIndex.current = null;
							}}
							actions={
								<>
									<Action
										aria-label={`Move ${entry} up`}
										disabled={i === 0}
										onClick={() =>
											set({ sourcePriority: moveEntry(state.sourcePriority, i, i - 1) })
										}
									>
										Up
									</Action>
									<Action
										aria-label={`Move ${entry} down`}
										disabled={i === priorityEntries.length - 1}
										onClick={() =>
											set({ sourcePriority: moveEntry(state.sourcePriority, i, i + 1) })
										}
									>
										Down
									</Action>
									<Action
										aria-label={`Remove ${entry} from priority`}
										onClick={() => set({ sourcePriority: removeAt(state.sourcePriority, i) })}
									>
										Remove
									</Action>
								</>
							}
						/>
					))}
				</Lines>
			) : (
				<Note>None. The most recently active app shows.</Note>
			)}

			<Label>Ignored</Label>
			{ignoreEntries.length ? (
				<Lines aria-label="Ignored sources">
					{ignoreEntries.map((entry, i) => (
						<Line
							key={`${i}-${entry}`}
							name={entry}
							title={entry}
							meta={entryActive(entry) ? 'Running' : undefined}
							actions={
								<Action
									aria-label={`Remove ${entry} from the ignore list`}
									onClick={() => set({ ignoreList: removeAt(state.ignoreList, i) })}
								>
									Remove
								</Action>
							}
						/>
					))}
				</Lines>
			) : (
				<Note>None.</Note>
			)}

			<Actions>
				<Action tone={armed ? 'danger' : 'quiet'} onClick={onReset}>
					{armed ? 'Click again to reset' : 'Reset both lists'}
				</Action>
			</Actions>

			<SubSection title="Edit as text">
				<Note>
					One app per line. Part of a name is enough: foobar2000 matches foobar2000.exe. Use this
					for apps that aren’t running.
				</Note>
				<Field label="Priority" stack>
					<TextArea
						code
						rows={4}
						aria-label="Source priority list, one id per line"
						value={state.sourcePriority}
						onChange={(e) => set({ sourcePriority: e.currentTarget.value })}
						onBlur={(e) => set({ sourcePriority: normalizeList(e.currentTarget.value) })}
					/>
				</Field>
				<Field label="Ignored" stack>
					<TextArea
						code
						rows={4}
						aria-label="Ignore list, one id per line"
						value={state.ignoreList}
						onChange={(e) => set({ ignoreList: e.currentTarget.value })}
						onBlur={(e) => set({ ignoreList: normalizeList(e.currentTarget.value) })}
					/>
				</Field>
			</SubSection>

			<SubSection title="Sensors">
				<Lines aria-label="Now playing sensors">
					{sensorRows.map((s) => (
						<CopyLine key={s.sensor} id={s.sensor} name={s.sensor} meta={fmtSensorValue(s.value)} />
					))}
				</Lines>
				{caps ? (
					<>
						<Note>This app supports: {controls(true) || 'no controls'}.</Note>
						{controls(false) && <Note>Not supported: {controls(false)}.</Note>}
					</>
				) : (
					current && <Note>This app’s controls are unknown.</Note>
				)}
			</SubSection>
		</>
	);
}
