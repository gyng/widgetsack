// When a container shows: always, while an app is open, or by a sensor value. Emits a whole Condition,
// or undefined for "always". Text commits on blur, so typing is one undo step; the rest commits at once.
// See core/condition.ts for the schema and how it is evaluated.
import { COMPARE_OPS, type CompareOp, type Condition } from '../core/condition';
import { Field, Input, Switch } from '../studio/kit';
import Select, { type SelectOption } from './Select';

const OP_LABELS: Record<CompareOp, string> = {
	'>': 'Greater than',
	'>=': 'At least',
	'<': 'Less than',
	'<=': 'At most',
	'==': 'Equal to',
	'!=': 'Not equal to'
};

type Props = {
	value?: Condition;
	sensors?: SelectOption[];
	onChange: (condition: Condition | undefined) => void;
	dirty?: boolean;
};

export default function ConditionEditor({ value, sensors = [], onChange, dirty }: Props) {
	const negate = !!value?.negate;

	const setKind = (kind: string) => {
		if (kind === 'always') onChange(undefined);
		else if (kind === 'sensor')
			onChange({ kind: 'sensor', sensorId: sensors[0].value, op: '>', value: '', negate });
		else onChange(value ? { kind: 'appOpen', negate } : { kind: 'appOpen' });
	};

	const text = (
		label: string,
		current: string,
		placeholder: string,
		commit: (text: string) => void,
		help?: string
	) => (
		<Field label={label} help={help}>
			<Input
				key={current}
				aria-label={label}
				defaultValue={current}
				placeholder={placeholder}
				onBlur={(e) => {
					if (e.currentTarget.value !== current) commit(e.currentTarget.value);
				}}
			/>
		</Field>
	);

	return (
		<>
			<Field label="Show" dirty={dirty}>
				<Select
					value={value?.kind ?? 'always'}
					options={[
						{ value: 'always', label: 'Always' },
						{ value: 'appOpen', label: 'When an app is open' },
						// Needs a real sensor: with none, it would be dropped on the next load.
						...(sensors.length || value?.kind === 'sensor'
							? [{ value: 'sensor', label: 'By a sensor value' }]
							: [])
					]}
					onChange={setKind}
					aria-label="condition type"
				/>
			</Field>
			{value?.kind === 'appOpen' && (
				<>
					{text('App', value.matchExe ?? '', 'spotify.exe', (next) =>
						onChange({ ...value, matchExe: next.trim() || undefined })
					)}
					{text('Window title', value.matchTitle ?? '', '* - YouTube*', (next) =>
						onChange({ ...value, matchTitle: next.trim() || undefined })
					)}
					{text(
						'Window class',
						value.matchClass ?? '',
						'Chrome_WidgetWin_1',
						(next) => onChange({ ...value, matchClass: next.trim() || undefined }),
						'In a title or class, * matches any text and ? one character.'
					)}
				</>
			)}
			{value?.kind === 'sensor' && (
				<>
					<Field label="Sensor">
						<Select
							value={value.sensorId}
							options={sensors}
							placeholder="Pick a sensor"
							onChange={(sensorId) => onChange({ ...value, sensorId })}
							aria-label="condition sensor"
						/>
					</Field>
					<Field label="Is">
						<Select
							value={value.op}
							options={COMPARE_OPS.map((op) => ({ value: op, label: OP_LABELS[op] }))}
							onChange={(op) => onChange({ ...value, op: op as CompareOp })}
							aria-label="condition operator"
						/>
					</Field>
					{text('Value', value.value, '80 or on', (next) => onChange({ ...value, value: next }))}
				</>
			)}
			{value && (
				<Field label="Hide instead">
					<Switch
						aria-label="Hide instead"
						checked={negate}
						onChange={(e) => onChange({ ...value, negate: e.currentTarget.checked || undefined })}
					/>
				</Field>
			)}
		</>
	);
}
