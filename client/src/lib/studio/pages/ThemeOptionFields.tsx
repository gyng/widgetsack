// The simple half of theming: a few named choices over the selected theme, then the settings that theme
// declares. Everything defaults to the theme's own look, so a choice can always be put back.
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
import { Field } from '../kit';

export type ThemeOptionFieldsProps = {
	overrides: Tokens;
	settings: ThemeSetting[];
	onOption: (option: keyof ThemeOptions, value: string) => void;
	/** '' puts the theme's own value back. */
	onSetting: (key: string, value: string) => void;
};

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

export default function ThemeOptionFields({
	overrides,
	settings,
	onOption,
	onSetting
}: ThemeOptionFieldsProps) {
	const now = readThemeOptions(overrides);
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
