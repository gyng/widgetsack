// The simple half of theming: a few named choices over the selected theme, then the settings that theme
// declares. Everything defaults to the theme's own look, so a choice can always be put back.
import { useEffect, useState } from 'react';
import { fontStepsOf } from '../../bridge/fonts';
import type { FontSteps } from '../../core/fontFace';
import {
	COLOR_CHOICES,
	CUSTOM,
	FONT_CHOICES,
	FONT_VARIANTS,
	readThemeOptions,
	SIZE_CHOICES,
	STYLE_CHOICES,
	type Choice,
	type ThemeOptions,
	type ThemeSetting
} from '../../core/themeOptions';
import type { Tokens } from '../../core/tokens';
import Select from '../../widgets/Select';
import { useThemeValues } from '../../widgets/useThemeValues';
import { Field } from '../kit';

export type ThemeOptionFieldsProps = {
	overrides: Tokens;
	settings: ThemeSetting[];
	onOption: (option: keyof ThemeOptions, value: string) => void;
	/** '' puts the theme's own value back. */
	onSetting: (key: string, value: string) => void;
};

const FONT_KEYS = ['--np-font-display'];
const THEME: Choice = { value: '', label: 'From theme' };

function Pick({
	label,
	value,
	choices,
	onChange
}: {
	label: string;
	value: string;
	choices: Choice[];
	onChange: (value: string) => void;
}) {
	// A value set by hand (Custom, or a token typed below) is named, but there is nothing to pick.
	const listed = choices.some((choice) => choice.value === value)
		? choices
		: [...choices, { value, label: 'Custom' }];
	return (
		<Field label={label}>
			<Select aria-label={label} value={value} options={listed} onChange={onChange} />
		</Field>
	);
}

/** What the font offers. Until that is known, and if the fonts can't be listed, nothing is. */
function useFontSteps(stack: string): FontSteps {
	const [steps, setSteps] = useState<FontSteps>({ weights: [], widths: [] });
	useEffect(() => {
		let current = true;
		fontStepsOf(stack).then(
			(next) => current && setSteps(next),
			() => undefined
		);
		return () => {
			current = false;
		};
	}, [stack]);
	return steps;
}

export default function ThemeOptionFields({
	overrides,
	settings,
	onOption,
	onSetting
}: ThemeOptionFieldsProps) {
	const now = readThemeOptions(overrides);
	const { weights, widths } = useFontSteps(useThemeValues(FONT_KEYS)['--np-font-display'] ?? '');
	const option = (label: string, key: keyof ThemeOptions, choices: Choice[]) => (
		<Pick
			label={label}
			value={now[key]}
			choices={choices}
			onChange={(value) => value !== CUSTOM && onOption(key, value)}
		/>
	);
	return (
		<>
			{option('Font', 'font', [THEME, ...FONT_CHOICES])}
			{now.font === 'pixel' && option('Font variant', 'variant', FONT_VARIANTS)}
			{weights.length > 0 && option('Font weight', 'weight', [THEME, ...weights])}
			{widths.length > 0 && option('Font width', 'width', [THEME, ...widths])}
			{option('Colors', 'colors', [THEME, ...COLOR_CHOICES])}
			{option('Style', 'style', [THEME, ...STYLE_CHOICES])}
			{option('Text size', 'size', [THEME, ...SIZE_CHOICES])}
			{settings.map(({ key, label, choices, value }) => (
				<Pick
					key={key}
					label={label}
					value={overrides[key] ?? value}
					choices={choices}
					onChange={(next) => onSetting(key, next === value ? '' : next)}
				/>
			))}
		</>
	);
}
