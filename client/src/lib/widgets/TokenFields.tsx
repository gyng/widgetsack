// The friendly theme-token editor (molecule): renders the common TOKEN_FIELDS by `kind` — a colour
// swatch+text (ColorField), a font picker (text + datalist), or a plain text field (radius/gap) — and
// a "Clear N overrides" reset. ONE component, two call sites: the Themes section edits the GLOBAL
// overrides; the Inspector edits the SELECTED widget's own overrides. `onSet(key,'')` clears one key;
// `onClear` drops them all. `baseValues` (the last-saved values) drives the per-field dirty flag.
import { useId } from 'react';
import type { Presentation } from '../core/widgetPresentation';
import { TOKEN_FIELDS } from './themeTokens';
import { Action, Actions, Field, Input, Label } from '../studio/kit';
import { sentence } from '../studio/properties/text';
import ColorField from './ColorField';
import DesignPresets from './DesignPresets';
import { useThemeValues } from './useThemeValues';

const TOKEN_KEYS = TOKEN_FIELDS.map((t) => t.key);

// Suggestions for the font fields (the value is still free text — any installed family works, and
// the studio @font-faces whatever it finds in the assembled CSS, see core/tokens.extractFontFamilies).
const COMMON_FONTS = [
	'Bahnschrift',
	'Segoe UI',
	'Segoe UI Variable',
	'Calibri',
	'Cascadia Code',
	'Consolas',
	'Arial',
	'Arial Narrow',
	'Tahoma',
	'Verdana',
	'Georgia',
	'Times New Roman',
	'Courier New',
	'Impact'
];

type Props = {
	onApplyPresentation?: (mode: Presentation, tokens: Record<string, string>) => void;
	values: Record<string, string>;
	baseValues?: Record<string, string> | null; // last-saved values → per-field dirty flag
	onSet: (key: string, value: string) => void;
	onClear: () => void;
	onApply?: (tokens: Record<string, string>) => void;
	clearTitle?: string;
};

export default function TokenFields({
	onApplyPresentation,
	values,
	baseValues,
	onSet,
	onClear,
	onApply,
	clearTitle
}: Props) {
	const fontListId = useId();
	const themed = useThemeValues(TOKEN_KEYS);
	const count = Object.keys(values).length;
	// Commit a text/font field on blur only when it actually changed (no redundant undo/save entries).
	const commit = (key: string, next: string, cur: string) => {
		if (next !== cur) onSet(key, next);
	};

	return (
		<>
			{(onApply || onApplyPresentation) && (
				<DesignPresets
					values={values}
					onApply={onApply}
					onApplyPresentation={onApplyPresentation}
				/>
			)}
			<Label>Theme overrides</Label>
			{TOKEN_FIELDS.map((t) => {
				const v = values[t.key] ?? '';
				return (
					<Field
						key={t.key}
						label={sentence(t.label)}
						dirty={!!baseValues && (baseValues[t.key] ?? '') !== v}
					>
						{t.kind === 'color' ? (
							<ColorField
								value={v}
								placeholder={themed[t.key] || t.ph}
								ariaLabel={t.label}
								onChange={(nv) => onSet(t.key, nv)}
							/>
						) : (
							<Input
								key={`${t.key}:${v}`}
								defaultValue={v}
								placeholder={themed[t.key] || t.ph}
								aria-label={t.label}
								list={t.kind === 'font' ? fontListId : undefined}
								onBlur={(e) => commit(t.key, e.currentTarget.value, v)}
							/>
						)}
					</Field>
				);
			})}
			<datalist id={fontListId}>
				{COMMON_FONTS.map((f) => (
					<option key={f} value={f} />
				))}
			</datalist>
			{count > 0 && (
				<Actions>
					<Action tone="quiet" title={clearTitle} onClick={onClear}>
						Clear {count} override{count === 1 ? '' : 's'}
					</Action>
				</Actions>
			)}
		</>
	);
}
