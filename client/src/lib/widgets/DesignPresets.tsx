import { useState, type CSSProperties } from 'react';
import {
	DESIGN_STYLES,
	DESIGN_DENSITIES,
	applyDesignPreset,
	type DesignStyle,
	type DesignDensity
} from '../core/designPresets';
import type { Tokens } from '../core/tokens';
import { PRESENTATIONS, type Presentation } from '../core/widgetPresentation';
import { Action, Actions, Field, Label, Switch } from '../studio/kit';
import '../studio/properties/properties.css';
import Select from './Select';

/** Pick a look, see it on a sample reading, then apply it as one undoable edit. */
export default function DesignPresets({
	values,
	onApply,
	onApplyPresentation
}: {
	/** Given for a widget: the preset may also change which readings and charts show. */
	onApplyPresentation?: (mode: Presentation, tokens: Tokens) => void;
	values: Tokens;
	onApply?: (tokens: Tokens) => void;
}) {
	const [presentation, setPresentation] = useState<Presentation>('compact');
	const [style, setStyle] = useState<DesignStyle>('transparent');
	const [density, setDensity] = useState<DesignDensity>('large');
	const [replace, setReplace] = useState(false);
	const tokens = applyDesignPreset(values, style, density, replace);
	const choice = <T extends string>(
		label: string,
		name: string,
		value: T,
		list: readonly { id: T; name: string; description: string }[],
		onChange: (value: T) => void
	) => (
		<div title={list.find((item) => item.id === value)!.description}>
			<Field label={label}>
				<Select
					aria-label={name}
					value={value}
					options={list.map((item) => ({ value: item.id, label: item.name }))}
					onChange={(next) => onChange(next as T)}
				/>
			</Field>
		</div>
	);
	return (
		<div role="group" aria-label="Widget design preset">
			<Label>Preset</Label>
			{onApplyPresentation &&
				choice('Detail', 'Widget presentation', presentation, PRESENTATIONS, setPresentation)}
			{choice<DesignStyle>('Style', 'Design style', style, DESIGN_STYLES, setStyle)}
			{choice<DesignDensity>('Density', 'Design density', density, DESIGN_DENSITIES, setDensity)}
			<div title="Off: the theme overrides you set below stay as they are">
				<Field label="Overwrite">
					<Switch
						aria-label="Replace matching token overrides"
						checked={replace}
						onChange={(e) => setReplace(e.currentTarget.checked)}
					/>
				</Field>
			</div>
			<div
				className="st-sample"
				aria-label="Design preset preview"
				style={
					{
						...tokens,
						padding: '8px',
						background: 'var(--np-widget-bg)',
						boxShadow: 'var(--np-widget-shadow)',
						borderRadius: 'var(--np-radius)',
						fontFamily: 'var(--np-font)',
						fontSize: 'var(--np-text-body)',
						lineHeight: 'var(--np-line-body)'
					} as CSSProperties
				}
			>
				<span
					style={{
						fontSize: 'var(--np-text-caption)',
						color: 'var(--np-muted)',
						marginRight: 'var(--np-gap)'
					}}
				>
					CPU
				</span>
				<b>37%</b>
				<span aria-hidden="true" style={{ marginLeft: 'var(--np-gap)', color: 'var(--np-accent)' }}>
					▁▂▅▃▆▅
				</span>
			</div>
			<Actions>
				<Action
					aria-label="Apply design preset"
					onClick={() =>
						onApplyPresentation ? onApplyPresentation(presentation, tokens) : onApply!(tokens)
					}
				>
					Apply preset
				</Action>
			</Actions>
		</div>
	);
}
