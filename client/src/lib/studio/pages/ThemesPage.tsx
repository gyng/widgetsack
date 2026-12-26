// Themes page: change a few options on the current theme, pick another one, or go further with single
// values and CSS. Options and values stay when the theme changes, until they are cleared. The preview shows real meters under the same global
// token CSS the overlay gets, so it restyles as you edit.
import type { ComponentProps, ReactNode } from 'react';
import type { AutoTheme } from '../../widgets/canvas/useAutoTheme';
import type { GpuView } from '../../widgets/shader/GpuLayer';
import EffectNote from './EffectNote';
import ThemeList, { type ThemeListProps } from '../../widgets/ThemeList';
import ThemePreview from '../../widgets/ThemePreview';
import TokenFields from '../../widgets/TokenFields';
import ThemeOptionFields, { type ThemeOptionFieldsProps } from './ThemeOptionFields';
import { Action, Actions, Field, Head, Link, Note, Section, Switch } from '../kit';

/** From here the themes have the preview beside them, not under it (studio.css). */
const BESIDE = 1100;

export type ThemesPageProps = {
	themes: ThemeListProps;
	/** Whether every monitor has the same theme; null with one monitor, where it makes no difference. */
	lock: { on: boolean; onChange: (on: boolean) => void; monitor: string } | null;
	/** Chooses the monitor, when each has a theme of its own. */
	picker?: ReactNode;
	options: ThemeOptionFieldsProps;
	/** What the current theme draws with the graphics card. */
	gpu: GpuView | null;
	/** It is a picture that would cover other apps, so the overlay leaves it out. */
	hiddenByLayer: boolean;
	onWidgetLayer: () => void;
	/** Go to the settings that limit it. */
	onGpuLimits: () => void;
	/** Open the CSS editor on the active theme: edits your own, copies a built-in, else starts one. */
	onEditCss: () => void;
	autoTheme: AutoTheme;
	tokens: ComponentProps<typeof TokenFields>;
};

export default function ThemesPage({
	themes,
	lock,
	picker,
	options,
	gpu,
	hiddenByLayer,
	onWidgetLayer,
	onGpuLimits,
	onEditCss,
	autoTheme,
	tokens
}: ThemesPageProps) {
	const { active, groups } = themes;
	const builtIn = groups.some((g) => g.items.some((item) => item.value === active));
	const withNote = (group: ThemeListProps['groups'][number]) =>
		group.key === 'gpu'
			? {
					...group,
					note: (
						<Note>
							These use the graphics card and more battery.{' '}
							<Link onClick={onGpuLimits}>Limit them in Settings.</Link>
						</Note>
					)
				}
			: group;
	return (
		<>
			<Head title="Themes">{picker}</Head>
			<div className="st-theming">
				<aside aria-label="This theme">
					<ThemePreview gpu={gpu} />
					{gpu && <EffectNote view={gpu} />}
					{hiddenByLayer && (
						<div className="st-effect-off">
							<Note>
								On your desktop this effect is off, because your widgets are above other windows and
								it would cover them. <Link onClick={onWidgetLayer}>Change the widget layer.</Link>
							</Note>
						</div>
					)}
					<Section title="Adjust" defaultOpen={window.innerWidth >= BESIDE}>
						<ThemeOptionFields {...options} />
					</Section>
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
						{autoTheme.status === 'fail' && (
							<Note tone="error">Couldn’t read the image’s colors.</Note>
						)}
						<TokenFields {...tokens} />
					</Section>
					<Actions>
						<Action onClick={onEditCss}>
							{active === '' ? 'New theme' : builtIn ? 'New from this theme' : 'Edit theme CSS'}
						</Action>
					</Actions>
				</aside>
				<div>
					{lock && (
						<Field
							label="One theme for all monitors"
							help={
								!lock.on &&
								(lock.monitor
									? `This theme is only for ${lock.monitor}.`
									: 'This theme is only for this monitor.')
							}
						>
							<Switch checked={lock.on} onChange={(e) => lock.onChange(e.currentTarget.checked)} />
						</Field>
					)}
					<ThemeList {...themes} groups={groups.map(withNote)} />
				</div>
			</div>
		</>
	);
}
