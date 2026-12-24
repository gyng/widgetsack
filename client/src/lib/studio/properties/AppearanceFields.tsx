import CssEditor from '../../widgets/CssEditor';
import Select from '../../widgets/Select';
import TokenFields from '../../widgets/TokenFields';
import { useThemeValues } from '../../widgets/useThemeValues';
import { GLASS_TOKEN, glassOf } from '../../core/glass';
import type { Group, WidgetInstance } from '../../core/layoutTree';
import { Field } from '../kit';
import type { OnOp } from './fields';

const GLASS = [
	{ value: 'none', label: 'Off' },
	{ value: 'regular', label: 'Regular' },
	{ value: 'clear', label: 'Clear' }
];
const GLASS_KEYS = [GLASS_TOKEN];

/** Design preset, theme overrides and CSS for one widget or group. */
export default function AppearanceFields({
	unit,
	saved,
	cssDirty,
	cssLabel,
	onCss,
	onOp
}: {
	unit: WidgetInstance | Group;
	saved?: WidgetInstance | Group | null;
	cssDirty: boolean;
	cssLabel: string;
	onCss: (css: string | undefined) => void;
	onOp: OnOp;
}) {
	const { id } = unit;
	const themed = glassOf(useThemeValues(GLASS_KEYS)[GLASS_TOKEN] ?? '') ?? 'none';
	const own = unit.tokens?.[GLASS_TOKEN];
	return (
		<>
			<Field label="Glass" dirty={!!saved && saved.tokens?.[GLASS_TOKEN] !== own}>
				<Select
					aria-label="Glass"
					value={own ? (glassOf(own) ?? 'none') : themed}
					options={GLASS}
					onChange={(value) =>
						onOp({
							op: 'setWidgetToken',
							id,
							key: GLASS_TOKEN,
							value: value === themed ? '' : value
						})
					}
				/>
			</Field>
			<TokenFields
				values={unit.tokens ?? {}}
				baseValues={saved?.tokens ?? null}
				onApplyPresentation={(presentation, tokens) =>
					onOp({ op: 'applyWidgetDesign', ids: [id], presentation, tokens })
				}
				onSet={(key, value) => onOp({ op: 'setWidgetToken', id, key, value })}
				onClear={() => onOp({ op: 'clearWidgetTokens', id })}
				clearTitle="Use the theme again for this widget"
			/>
			<Field label="CSS" stack dirty={cssDirty}>
				<CssEditor
					value={unit.css ?? ''}
					onBlur={(css) => onCss(css || undefined)}
					placeholder="color: red;  .value …"
					ariaLabel={cssLabel}
				/>
			</Field>
		</>
	);
}

/** Shown next to "Appearance", so an override in effect is visible while the section is closed. */
export const overrideCount = (unit: WidgetInstance | Group): string | undefined => {
	const count = Object.keys(unit.tokens ?? {}).length;
	return count ? `${count} changed` : undefined;
};
