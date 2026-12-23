// A colour token input (atom, presentational): a native swatch for quick picking plus a text field
// that holds the exact value — so rgba() alpha and named colours (which the swatch can't represent)
// still round-trip. Editing the swatch writes `#rrggbb`; editing the text writes its raw value
// (committed on blur, so we don't churn an undo/save per keystroke). The swatch mirrors the current
// value (or the inherited placeholder when empty) via toHexColor. × clears the override.
import { useState } from 'react';
import { toHexColor } from './colorHex';
import { isValidColor } from './themeTokens';
import { Action, Input } from '../studio/kit';
import '../studio/properties/properties.css';

type Props = {
	value: string; // the override ('' = none / inherit)
	placeholder?: string; // the inherited/default value, shown faint + reflected in the swatch
	ariaLabel?: string;
	id?: string; // the text input's id, so an external <label htmlFor> can name it
	clearTitle?: string; // tooltip on × (default: the token-override wording)
	onChange: (value: string) => void; // commit a new value ('' clears)
};

export default function ColorField({
	value,
	placeholder,
	ariaLabel,
	id,
	clearTitle = 'Clear this override',
	onChange
}: Props) {
	// Local text state so typing doesn't commit (and re-render the world) on every keystroke; resync
	// when the external value changes (Clear, theme switch, selecting another widget).
	const [text, setText] = useState(value);
	// Resync during render when the external value changes (Clear, theme switch, selecting another
	// widget) — the store-previous idiom, so typing (which only touches local `text`) isn't clobbered.
	const [prevValue, setPrevValue] = useState(value);
	if (value !== prevValue) {
		setPrevValue(value);
		setText(value);
	}

	const swatch = toHexColor(text || placeholder || '');
	const invalid = !isValidColor(text);

	return (
		<span className="st-color">
			<Input
				id={id}
				value={text}
				placeholder={placeholder}
				title={text || placeholder}
				aria-label={ariaLabel}
				aria-invalid={invalid}
				onChange={(e) => setText(e.currentTarget.value)}
				onBlur={() => {
					if (text !== value) onChange(text);
				}}
			/>
			{text && (
				<Action
					tone="quiet"
					title={clearTitle}
					aria-label="clear"
					onClick={() => {
						setText('');
						onChange('');
					}}
				>
					×
				</Action>
			)}
			<input
				type="color"
				className="st-swatch"
				value={swatch ?? '#000000'}
				data-empty={!swatch}
				aria-label={ariaLabel ? `${ariaLabel} swatch` : 'colour swatch'}
				onChange={(e) => {
					setText(e.currentTarget.value);
					onChange(e.currentTarget.value);
				}}
			/>
		</span>
	);
}
