import { useState } from 'react';
import type { UsageItem } from '../core/aiUsage';
import type { UsageSettings } from '../core/aiUsageSettings';
import { Field, Input, Switch } from '../studio/kit';
import { typedNumber } from '../studio/properties/fields';
import { sentence } from '../studio/properties/text';
import Select from './Select';

type NumberKey = 'graphHours' | 'rateHours' | 'warning' | 'critical';

/** A number that is only saved while it is in range, so it can be cleared and typed a digit at a time. */
function RangeInput({
	value,
	min,
	max,
	step,
	onCommit
}: {
	value: number;
	min: number;
	max: number;
	step?: number;
	onCommit: (value: number) => void;
}) {
	const [draft, setDraft] = useState<string | null>(null);
	return (
		<Input
			type="number"
			min={min}
			max={max}
			step={step}
			value={draft ?? value}
			onChange={(e) => {
				setDraft(e.currentTarget.value);
				const next = typedNumber(e.currentTarget);
				if (next !== null && next >= min && next <= max) onCommit(next);
			}}
			onBlur={() => setDraft(null)}
		/>
	);
}

/** The settings of one reading of an AI Usage provider. */
export default function UsageItemSettingsEditor({
	item,
	value,
	onChange
}: {
	item: UsageItem | 'eta';
	value: UsageSettings;
	onChange: (value: Partial<UsageSettings>) => void;
}) {
	const choice = (
		label: string,
		current: string,
		options: string[],
		commit: (next: string) => void
	) => (
		<Field label={label}>
			<Select
				aria-label={label}
				value={current}
				options={options.map((o) => ({ value: o, label: sentence(o) }))}
				onChange={commit}
			/>
		</Field>
	);
	const number = (label: string, key: NumberKey, min: number, max: number, step?: number) => (
		<Field label={label}>
			<RangeInput
				min={min}
				max={max}
				step={step}
				value={value[key]}
				onCommit={(next) => onChange({ [key]: next })}
			/>
		</Field>
	);

	if (item === 'graph')
		return (
			<>
				{choice('Metric', value.graphMetric, ['tokens', 'credits', 'quota'], (next) =>
					onChange({ graphMetric: next as UsageSettings['graphMetric'] })
				)}
				{number('Hours shown', 'graphHours', 1, 720)}
			</>
		);
	if (item === 'eta') return number('Rate over (h)', 'rateHours', 0.25, 24, 0.25);
	if (item === 'resets')
		return choice('Format', value.resetDisplay, ['countdown', 'date', 'both'], (next) =>
			onChange({ resetDisplay: next as UsageSettings['resetDisplay'] })
		);
	return (
		<>
			{choice('Display', value.remaining ? 'left' : 'used', ['left', 'used'], (next) =>
				onChange({ remaining: next === 'left' })
			)}
			{['session', 'week', 'other'].includes(item) && (
				<>
					<Field label="Show suffix">
						<Switch
							aria-label="Show left / used suffix"
							checked={value.showMode}
							onChange={(e) => onChange({ showMode: e.currentTarget.checked })}
						/>
					</Field>
					{number('Warn at (%)', 'warning', 0, 100)}
					{number('Critical at (%)', 'critical', 0, 100)}
				</>
			)}
		</>
	);
}
