import { useState } from 'react';
import { errorText } from '../core/errorText';
import {
	usageProviders,
	usageItems,
	usageSourceKey,
	type UsageProvider,
	type UsageSnapshot,
	type UsageSource
} from '../core/aiUsage';
import { readAiUsage } from './plugins/ai-usage-commands';
import { approveUsageCommand, requestUsageRefresh } from './plugins/ai-usage-source';
import { Action, Actions, Field, Input, Item, Section, Switch, TextArea } from '../studio/kit';
import { sentence } from '../studio/properties/text';
import Select from './Select';
import UsageItemSettingsEditor from './UsageItemSettingsEditor';
import { providerIcons, type ProviderIconChoice } from '../core/providerIcons';
import {
	readUsageSettings,
	resolveUsageSettings,
	type UsageSettings
} from '../core/aiUsageSettings';

type Reading = (typeof usageItems)[number];

const SOURCES: { value: UsageSource; label: string }[] = [
	{ value: 'codex', label: 'Codex' },
	{ value: 'claude', label: 'Claude' },
	{ value: 'openrouter', label: 'OpenRouter' },
	{ value: 'omp', label: 'OMP' },
	{ value: 'command', label: 'Command' }
];
const READINGS: Record<Reading, string> = {
	session: 'Session',
	week: 'Week',
	other: 'Other windows',
	tokens: 'Tokens',
	credits: 'Credits',
	banked: 'Banked resets',
	graph: 'Graph',
	eta: 'Rate / ETA',
	resets: 'Resets in'
};

/** The accounts an AI Usage widget reads: one section each, with its readings in display order. */
export default function UsageProvidersEditor({
	value,
	defaults,
	onChange
}: {
	value: unknown;
	defaults?: unknown;
	onChange: (value: UsageProvider[]) => void;
}) {
	const providers = usageProviders(value);
	const legacy = readUsageSettings(defaults);
	const [expanded, setExpanded] = useState('');
	const [added, setAdded] = useState('');
	const [rawOpen, setRawOpen] = useState(false);
	const editSettings = (index: number, key: Reading, changes: Partial<UsageSettings>) => {
		const p = providers[index];
		edit(index, { settings: { ...p.settings, [key]: { ...p.settings[key], ...changes } } });
	};
	const [source, setSource] = useState<UsageSource>('openrouter');
	const [test, setTest] = useState<{
		key: string;
		text: string;
		busy: boolean;
		snapshot?: UsageSnapshot;
	} | null>(null);
	const edit = (index: number, changes: Partial<UsageProvider>) =>
		onChange(providers.map((p, i) => (i === index ? { ...p, ...changes } : p)));
	const move = (index: number, direction: number) => {
		const next = [...providers];
		[next[index], next[index + direction]] = [next[index + direction], next[index]];
		onChange(next);
	};
	const moveItem = (index: number, key: Reading, direction: number) => {
		const p = providers[index];
		const selected = p.order.filter((item) => p[item]);
		const position = selected.indexOf(key);
		const order = [...p.order];
		const from = order.indexOf(key);
		const to = order.indexOf(selected[position + direction]);
		[order[from], order[to]] = [order[to], order[from]];
		edit(index, { order });
	};
	const runTest = async (p: UsageProvider) => {
		const key = usageSourceKey(p);
		setTest({ key, text: '', busy: true });
		try {
			const result = await readAiUsage(p);
			// Activation also refreshes; a built-in test wakes widgets so they show the new reading.
			if (p.command || p.source === 'command') approveUsageCommand(p);
			else requestUsageRefresh();
			setTest({
				key,
				text: `Valid response · ${result.metrics.length} readings${p.command ? ' · command activated locally' : ''}`,
				busy: false,
				snapshot: result
			});
		} catch (err) {
			setTest({ key, text: errorText(err), busy: false });
		}
	};
	const add = () => {
		const id = crypto.randomUUID();
		const label = source === 'command' ? 'Custom provider' : source;
		setAdded(id);
		onChange([...providers, ...usageProviders([{ id, source, label }])]);
	};

	const reading = (p: UsageProvider, i: number, key: Reading) => {
		const selected = p.order.filter((item) => p[item]);
		const position = selected.indexOf(key);
		const open = expanded === `${p.id}:${key}`;
		return (
			<li key={key}>
				<div className="st-reading">
					<Field label={READINGS[key]}>
						<Switch
							aria-label={READINGS[key]}
							checked={p[key]}
							onChange={(e) => edit(i, { [key]: e.currentTarget.checked })}
						/>
					</Field>
					<Action
						tone="quiet"
						aria-label={`Settings for ${p.label} ${key}`}
						aria-expanded={open}
						onClick={() => setExpanded(open ? '' : `${p.id}:${key}`)}
					>
						Edit
					</Action>
				</div>
				{open && (
					<div className="st-sub" role="group" aria-label={`${p.label} ${key} settings`}>
						<Field label="Name">
							<Input
								aria-label={`${p.label} ${key} label override`}
								placeholder="Default"
								value={p.labels[key] ?? ''}
								onChange={(e) => edit(i, { labels: { ...p.labels, [key]: e.currentTarget.value } })}
							/>
						</Field>
						{key !== 'banked' && (
							<UsageItemSettingsEditor
								item={key}
								value={resolveUsageSettings(p.settings[key], legacy)}
								onChange={(next) => editSettings(i, key, next)}
							/>
						)}
						<Actions>
							<Action
								tone="quiet"
								aria-label={`Move ${p.label} ${key} earlier`}
								disabled={!p[key] || position === 0}
								onClick={() => moveItem(i, key, -1)}
							>
								Move up
							</Action>
							<Action
								tone="quiet"
								aria-label={`Move ${p.label} ${key} later`}
								disabled={!p[key] || position === selected.length - 1}
								onClick={() => moveItem(i, key, 1)}
							>
								Move down
							</Action>
						</Actions>
					</div>
				)}
			</li>
		);
	};

	const provider = (p: UsageProvider, i: number) => {
		const text = (label: string, key: 'label' | 'env' | 'account', help?: string) => (
			<Field label={label} help={help}>
				<Input
					aria-label={label}
					value={p[key]}
					onChange={(e) => edit(i, { [key]: e.currentTarget.value })}
				/>
			</Field>
		);
		const tested = test?.key === usageSourceKey(p) ? test : null;
		return (
			<>
				<Field label="Enabled">
					<Switch
						aria-label="Enabled"
						checked={p.enabled}
						onChange={(e) => edit(i, { enabled: e.currentTarget.checked })}
					/>
				</Field>
				{text('Label', 'label')}
				<Field label="Icon">
					<Select
						aria-label="Icon"
						value={p.icon!}
						options={[
							{ value: 'auto', label: 'Automatic' },
							{ value: 'none', label: 'No icon' },
							...Object.entries(providerIcons).map(([id, name]) => ({ value: id, label: name }))
						]}
						onChange={(icon) => edit(i, { icon: icon as ProviderIconChoice })}
					/>
				</Field>
				<Field label="Source">
					<Select
						aria-label="Source"
						value={p.source}
						options={SOURCES}
						onChange={(next) => edit(i, { source: next as UsageSource })}
					/>
				</Field>
				<Field label="Layout">
					<Select
						aria-label="Layout"
						value={p.compact}
						options={['inherit', 'compact', 'detailed'].map((o) => ({
							value: o,
							label: sentence(o)
						}))}
						onChange={(next) => edit(i, { compact: next as UsageProvider['compact'] })}
					/>
				</Field>
				{p.source === 'openrouter' &&
					text('API key', 'env', 'The name of the environment variable that holds it.')}
				{p.source === 'claude' &&
					text('Profile', 'account', 'Blank reads ~/.claude, n reads ~/.claude-n.')}
				{p.source === 'omp' && text('Provider id', 'account', 'Blank reads all of them.')}
				<Field
					label="PowerShell command"
					stack
					help="Runs only after Test / activate on this computer. Keep secrets in environment variables."
				>
					<TextArea
						code
						rows={2}
						aria-label={`${p.label} usage command`}
						value={p.command}
						placeholder={
							p.source === 'command'
								? 'Print version 1 usage JSON to stdout'
								: 'Blank uses the built-in reader'
						}
						onChange={(e) => edit(i, { command: e.currentTarget.value })}
					/>
				</Field>
				<ol aria-label={`${p.label} reading order`}>{p.order.map((key) => reading(p, i, key))}</ol>
				<Actions>
					<Action
						disabled={test?.busy || (p.source === 'command' && !p.command.trim())}
						onClick={() => {
							void runTest(p);
						}}
					>
						Test / activate
					</Action>
					<Action
						tone="quiet"
						aria-label={`Move ${p.label} up`}
						disabled={i === 0}
						onClick={() => move(i, -1)}
					>
						Move up
					</Action>
					<Action
						tone="quiet"
						aria-label={`Move ${p.label} down`}
						disabled={i === providers.length - 1}
						onClick={() => move(i, 1)}
					>
						Move down
					</Action>
					<Action
						tone="danger"
						aria-label={`Remove ${p.label}`}
						onClick={() => onChange(providers.filter((_, index) => index !== i))}
					>
						Remove
					</Action>
				</Actions>
				{tested && (
					<output className="st-note" aria-live="polite">
						{tested.busy ? 'Testing…' : tested.text}
					</output>
				)}
				{tested?.snapshot && (
					<>
						<Item
							quiet
							name="Parsed readings"
							aria-expanded={rawOpen}
							onClick={() => setRawOpen(!rawOpen)}
						/>
						{rawOpen && <pre className="st-raw">{JSON.stringify(tested.snapshot, null, 2)}</pre>}
					</>
				)}
			</>
		);
	};

	return (
		<>
			{providers.map((p, i) => (
				<div key={p.id} role="group" aria-label={p.label || p.source}>
					<Section
						title={sentence(p.label || p.source)}
						meta={p.enabled ? undefined : 'off'}
						defaultOpen={p.id === added}
					>
						{provider(p, i)}
					</Section>
				</div>
			))}
			<div className="st-gap-above">
				<Field label="Add">
					<Select
						aria-label="New usage provider"
						value={source}
						options={SOURCES}
						onChange={(next) => setSource(next as UsageSource)}
					/>
				</Field>
			</div>
			<Actions>
				<Action onClick={add}>Add provider</Action>
				<Action tone="quiet" onClick={requestUsageRefresh}>
					Refresh now
				</Action>
			</Actions>
		</>
	);
}
