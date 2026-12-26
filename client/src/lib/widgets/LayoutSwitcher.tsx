// When a saved layout takes the place of a monitor's own, on the Saved and shared page. Every change is
// saved at once; the backend follows the rules (layout_switch.rs), and the user's own layouts stay as
// they are.
import { dateTag, t } from '../core/i18n';
import { errorText } from '../core/errorText';
import { useEffect, useRef, useState } from 'react';
import {
	layoutRules,
	onLayoutSwitched,
	setLayoutRules,
	shownNames,
	type ShownNames
} from '../bridge/layoutSwitch';
import { plainName } from '../core/builtinLayouts';
import {
	clockMinutes,
	clockText,
	freeHotkeys,
	newRule,
	startWhen,
	toggleDay,
	whenText,
	type LayoutRule,
	type LayoutWhen
} from '../core/layoutRules';
import { moveItem } from '../core/reorder';
import { anyAppKeys, onMac } from '../keyNames';
import { Field, Input, InsetInput, Label, Note, Pair } from '../studio/kit';
import ReorderList from '../studio/properties/ReorderList';
import type { MonitorOption } from './canvas/types';
import Select from './Select';

const KINDS: { value: LayoutWhen['kind']; label: string }[] = [
	{ value: 'asked', label: 'When I choose it' },
	{ value: 'time', label: 'At a time of day' },
	{ value: 'app', label: 'While an app is open' },
	// On a Mac a full-screen app has a Space of its own.
	...(onMac ? [] : [{ value: 'fullscreen' as const, label: 'While an app is full screen' }])
];
/** From Sunday, 2023-01-01. */
const DAYS = [0, 1, 2, 3, 4, 5, 6].map((day) => {
	const name = (weekday: 'short' | 'long') =>
		new Date(2023, 0, 1 + day).toLocaleDateString(dateTag(), { weekday });
	return { day, short: name('short'), long: name('long') };
});
const NO_KEYS = 'None';

export type LayoutSwitcherProps = {
	layoutNames: string[];
	monitors: Pick<MonitorOption, 'key' | 'label'>[];
};

export default function LayoutSwitcher({ layoutNames, monitors }: LayoutSwitcherProps) {
	const [rules, setRules] = useState<LayoutRule[] | null>(null);
	const [shown, setShown] = useState<ShownNames>({});
	const [open, setOpen] = useState<string | null>(null);
	const [taken, setTaken] = useState<string[]>([]);
	const [error, setError] = useState('');
	useEffect(() => {
		let current = true;
		void layoutRules()
			.catch(() => [])
			.then((saved) => current && setRules(saved));
		void shownNames().then((names) => current && setShown(names));
		const listening = onLayoutSwitched((names) => current && setShown(names));
		return () => {
			current = false;
			void listening.then((stop) => stop()).catch(() => undefined);
		};
	}, []);
	// One write at a time, in order: a slow one must not land on top of a newer one.
	const writes = useRef<Promise<unknown>>(Promise.resolve());
	const save = (next: LayoutRule[]) => {
		setRules(next);
		writes.current = writes.current
			.then(() => setLayoutRules(next))
			.then(
				(busy) => {
					setTaken(busy);
					setError('');
				},
				(err) => setError(errorText(err))
			);
	};
	if (!rules) return null;

	const monitorName = (key: string) =>
		monitors.find((m) => m.key === key)?.label ?? 'A monitor that is off';
	const settings = (id: string) => {
		const rule = rules.find((r) => r.id === id)!;
		const change = (patch: Partial<LayoutRule>) =>
			save(rules.map((r) => (r.id === id ? { ...r, ...patch } : r)));
		const { when } = rule;
		return (
			<>
				<Field label="Layout">
					<Select
						value={rule.layout}
						options={[...new Set([...layoutNames, rule.layout])].map((name) => ({
							value: name,
							label: plainName(name)
						}))}
						onChange={(layout) => change({ layout })}
						aria-label="Layout to show"
					/>
				</Field>
				{(monitors.length > 1 || !monitors.some((m) => m.key === rule.monitor)) && (
					<Field label="Monitor">
						<Select
							value={rule.monitor}
							options={[...new Set([...monitors.map((m) => m.key), rule.monitor])].map((key) => ({
								value: key,
								label: monitorName(key)
							}))}
							onChange={(monitor) => change({ monitor })}
							aria-label="Monitor it shows on"
						/>
					</Field>
				)}
				<Field label="Show it">
					<Select
						value={when.kind}
						options={KINDS}
						onChange={(kind) => change({ when: startWhen(kind as LayoutWhen['kind']) })}
						aria-label="When it shows"
					/>
				</Field>
				{when.kind === 'time' && (
					<>
						<Pair>
							{(['from', 'to'] as const).map((end) => (
								<InsetInput
									key={end}
									label={end === 'from' ? 'From' : 'To'}
									type="time"
									value={clockText(when[end])}
									onChange={(e) => {
										const minutes = clockMinutes(e.currentTarget.value);
										if (minutes !== null) change({ when: { ...when, [end]: minutes } });
									}}
								/>
							))}
						</Pair>
						<div className="st-days" role="group" aria-label="Days">
							{DAYS.map(({ day, short, long }) => (
								<button
									key={day}
									type="button"
									aria-label={long}
									aria-pressed={when.days.includes(day)}
									onClick={() => change({ when: { ...when, days: toggleDay(when.days, day) } })}
								>
									{short}
								</button>
							))}
						</div>
						<Note>{when.days.length ? 'On these days.' : 'Every day. Pick days to limit it.'}</Note>
					</>
				)}
				{when.kind === 'app' && (
					<Field label="App">
						<Input
							key={when.exe}
							defaultValue={when.exe}
							placeholder={onMac ? 'Photos' : 'game.exe'}
							aria-label="App that switches it"
							onBlur={(e) => {
								const exe = e.currentTarget.value.trim();
								if (exe !== when.exe) change({ when: { ...when, exe } });
							}}
						/>
					</Field>
				)}
				<Field label="Shortcut" help="Turns it on or off, from any app.">
					<Select
						value={rule.hotkey ?? NO_KEYS}
						options={[NO_KEYS, ...freeHotkeys(rules, rule)].map((keys) => ({
							value: keys,
							label: keys === NO_KEYS ? t('None') : anyAppKeys(keys)
						}))}
						onChange={(keys) => change({ hotkey: keys === NO_KEYS ? null : keys })}
						searchable={false}
						aria-label="Shortcut for it"
					/>
				</Field>
				{rule.hotkey && taken.includes(rule.hotkey) && (
					<Note tone="error">Another app already uses {anyAppKeys(rule.hotkey)}.</Note>
				)}
			</>
		);
	};

	return (
		<>
			<Label>Switch layouts</Label>
			<Note>
				Show a saved layout in place of a monitor’s own, for work, games or the night. If several
				apply, the first one shows. Your own layout stays as it is, and Studio always opens that
				one.
			</Note>
			{error && <Note tone="error">Not saved: {error}</Note>}
			<ReorderList
				label="Layout switches"
				noun="switch"
				items={rules.map((rule) => ({
					id: rule.id,
					name: plainName(rule.layout),
					meta: shown[rule.monitor] === rule.layout ? 'Showing now' : whenText(rule)
				}))}
				open={open}
				onOpen={setOpen}
				onMove={(id, index) => save(moveItem(rules, id, index))}
				onRemove={(id) => save(rules.filter((rule) => rule.id !== id))}
			>
				{settings}
			</ReorderList>
			<Select
				value=""
				placeholder="Add a switch to…"
				options={layoutNames.map((name) => ({ value: name, label: plainName(name) }))}
				onChange={(layout) => {
					const rule = newRule(layout, monitors[0]?.key ?? 'default');
					setOpen(rule.id);
					save([...rules, rule]);
				}}
				aria-label="Add a layout switch"
			/>
		</>
	);
}
