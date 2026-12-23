// Themes page: pick a theme, edit its CSS, and override single colors on top of it. The overrides stay
// when the theme changes, until they are cleared. The preview shows real meters under the same global
// token CSS the overlay gets, so it restyles as you edit.
import type { ComponentProps } from 'react';
import type { AutoTheme } from '../../widgets/canvas/useAutoTheme';
import ThemeList, { type ThemeListProps } from '../../widgets/ThemeList';
import ThemePreview from '../../widgets/ThemePreview';
import TokenFields from '../../widgets/TokenFields';
import { Action, Actions, Head, Note, Section } from '../kit';

export type ThemesPageProps = {
	themes: ThemeListProps;
	/** Open the CSS editor on the active theme: edits your own, copies a built-in, else starts one. */
	onEditCss: () => void;
	autoTheme: AutoTheme;
	tokens: ComponentProps<typeof TokenFields>;
};

export default function ThemesPage({ themes, onEditCss, autoTheme, tokens }: ThemesPageProps) {
	const { active, groups } = themes;
	const builtIn = groups.some((g) => g.items.some((item) => item.value === active));
	return (
		<>
			<Head title="Themes" />
			<ThemeList {...themes} />
			<Actions>
				<Action onClick={onEditCss}>
					{active === '' ? 'New theme' : builtIn ? 'New from this theme' : 'Edit theme CSS'}
				</Action>
			</Actions>
			<Section title="Edit colors">
				<Note>These change single values on top of any theme, until you clear them.</Note>
				<ThemePreview />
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
