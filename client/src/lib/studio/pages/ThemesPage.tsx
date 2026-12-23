// Themes page: change a few options on the current theme, pick another one, or go further with single
// values and CSS. Options and values stay when the theme changes, until they are cleared. The preview shows real meters under the same global
// token CSS the overlay gets, so it restyles as you edit.
import type { ComponentProps } from 'react';
import type { ShaderKind } from '../../core/traceScene';
import type { AutoTheme } from '../../widgets/canvas/useAutoTheme';
import ThemeList, { type ThemeListProps } from '../../widgets/ThemeList';
import ThemePreview from '../../widgets/ThemePreview';
import TokenFields from '../../widgets/TokenFields';
import ThemeOptionFields, { type ThemeOptionFieldsProps } from './ThemeOptionFields';
import { Action, Actions, Head, Label, Note, Section } from '../kit';

export type ThemesPageProps = {
	themes: ThemeListProps;
	options: ThemeOptionFieldsProps;
	/** The shader the current theme asks for. */
	shader: ShaderKind | null;
	/** Open the CSS editor on the active theme: edits your own, copies a built-in, else starts one. */
	onEditCss: () => void;
	autoTheme: AutoTheme;
	tokens: ComponentProps<typeof TokenFields>;
};

export default function ThemesPage({
	themes,
	options,
	shader,
	onEditCss,
	autoTheme,
	tokens
}: ThemesPageProps) {
	const { active, groups } = themes;
	const builtIn = groups.some((g) => g.items.some((item) => item.value === active));
	return (
		<>
			<Head title="Themes" />
			<ThemePreview shader={shader} />
			<div className="st-options">
				<ThemeOptionFields {...options} />
			</div>
			<Label>Theme</Label>
			<ThemeList {...themes} />
			<Actions>
				<Action onClick={onEditCss}>
					{active === '' ? 'New theme' : builtIn ? 'New from this theme' : 'Edit theme CSS'}
				</Action>
			</Actions>
			<Section title="Custom values">
				<Note>These change single values on top of any theme, until you clear them.</Note>
				{autoTheme.canAuto ? (
					<Action
						onClick={() => void autoTheme.run()}
						disabled={autoTheme.busy}
						aria-busy={autoTheme.busy}
						title="Take a readable accent and text color from your background image"
					>
						{autoTheme.busy ? 'Reading…' : 'Use background image colors'}
					</Action>
				) : (
					<Note>To take colors from your wallpaper, set an image background first.</Note>
				)}
				{autoTheme.status === 'done' && <Note tone="ok">Applied to your widgets.</Note>}
				{autoTheme.status === 'fail' && <Note tone="error">Couldn’t read the image’s colors.</Note>}
				<TokenFields {...tokens} />
			</Section>
		</>
	);
}
