import { useState, type ReactNode } from 'react';
import { exprRefs, templateRefs } from '../../core/textTemplate';
import type { ConfigField } from '../../core/widget';
import { Action, Field, TextArea } from '../kit';
import type { ConfigContext } from './ConfigFieldRow';
import { sentence, textOf } from './text';

export type Formula = Extract<ConfigField, { kind: 'expr' }>;

/** The sensors a formula reads. One that is not in the catalog is marked, as it may be a typo. */
function FormulaSensors({ sensors, known }: { sensors: string[]; known: string[] }) {
	return (
		<span data-refs>
			Reads{' '}
			{sensors.map((id, i) => (
				<span key={id} data-unknown={!known.includes(id) || undefined}>
					{i > 0 && ', '}
					{id}
					{!known.includes(id) && ' (not found)'}
				</span>
			))}
		</span>
	);
}

/** A setting whose value can come from a formula instead. "fx" beside it opens the formula. */
export default function FormulaRow({
	label,
	name,
	dirty,
	formula,
	config,
	context,
	help,
	children
}: {
	label: string;
	/** What the formula computes, for its button's name. */
	name: string;
	dirty?: boolean;
	formula?: Formula;
	/** Where the formula is kept. */
	config: Readonly<Record<string, unknown>>;
	context: Pick<ConfigContext, 'showHelp' | 'sensors' | 'setConfig'> & {
		dirty: ReadonlySet<string>;
	};
	help?: ReactNode;
	children: ReactNode;
}) {
	const text = formula ? textOf(config[formula.key]) : '';
	const [open, setOpen] = useState(false);
	if (!formula)
		return (
			<Field label={label} dirty={dirty} help={help}>
				{children}
			</Field>
		);
	const shown = open || !!text;
	const refs = formula.result === 'text' ? templateRefs(text) : exprRefs(text);
	const about =
		context.showHelp && sentence([formula.help, formula.details].filter(Boolean).join(' '));
	return (
		<div className="st-fx" data-active={!!text}>
			<Field label={label} dirty={dirty} help={text ? 'The formula below is used instead.' : help}>
				{children}
			</Field>
			<Action
				tone="quiet"
				aria-expanded={shown}
				aria-label={`Formula for ${name}`}
				title={text ? 'Remove the formula' : 'Use a formula'}
				onClick={() => {
					if (text) context.setConfig(formula.key, undefined);
					setOpen(!shown);
				}}
			>
				fx
			</Action>
			{shown && (
				<Field
					stack
					label="Formula"
					dirty={context.dirty.has('config.' + formula.key)}
					help={
						(refs.length > 0 || about) && (
							<>
								{refs.length > 0 && <FormulaSensors sensors={refs} known={context.sensors} />}{' '}
								{about}
							</>
						)
					}
				>
					<TextArea
						code
						rows={2}
						aria-label={formula.label}
						value={text}
						placeholder={formula.result === 'text' ? 'CPU {round(cpu.total)}%' : 'mem.used / 2'}
						onInput={(e) =>
							context.setConfig(formula.key, e.currentTarget.value || undefined, true)
						}
					/>
				</Field>
			)}
		</div>
	);
}
