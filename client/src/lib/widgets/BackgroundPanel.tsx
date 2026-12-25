// Background page: a full-screen effect behind this monitor's widgets (color / image / video / web
// page), with its fit, sound, loop, opacity and dim. Purely a view: the spec + handlers live in
// canvas/useBackground and arrive as props; the only module call it makes itself is the stateless
// open-folder helper. The folder on disk is still `wallpapers/`; the UI says Background.
import type { ReactNode } from 'react';
import { BACKGROUND_FITS, BACKGROUND_KINDS, isMediaKind } from '../core/background';
import type { BackgroundFit, BackgroundKind, BackgroundSpec } from '../core/layoutTree';
import type { AutoTheme } from './canvas/useAutoTheme';
import { openWallpapersDir } from '../overlay';
import {
	Action,
	Actions,
	Field,
	Head,
	Input,
	Note,
	Radios,
	Range,
	ScreenPicture,
	Section,
	Switch
} from '../studio/kit';
import Select from './Select';

type Props = {
	bg: BackgroundSpec | undefined;
	wallpaperFiles: string[];
	refreshWallpapers: () => void;
	patchBg: (patch: Partial<BackgroundSpec>) => void;
	setBgKind: (kind: BackgroundKind) => void;
	clearBg: () => void;
	// Background auto-theme (issue #15) — the shared action (also offered on the Themes page) + a
	// "reset colors" callback (clears the token overrides).
	autoTheme?: AutoTheme;
	onClearTokens?: () => void;
	/** Chooses the monitor. */
	picker?: ReactNode;
};

const KIND_LABELS: Record<BackgroundKind, string> = {
	color: 'Color',
	image: 'Image',
	video: 'Video',
	web: 'Web page'
};
const FIT_LABELS: Record<BackgroundFit, string> = {
	cover: 'Cover',
	contain: 'Contain',
	fill: 'Stretch',
	center: 'Center',
	tile: 'Tile'
};
const KIND_HELP: Record<BackgroundKind, string> = {
	color: 'One color over the whole screen.',
	image: 'A picture from your wallpapers folder.',
	video: 'A video from your wallpapers folder, played behind the widgets.',
	web: 'A live web page. You can look at it, but not click in it.'
};
/** What each one puts on a screen, behind two lines that stand for a widget. */
const BEHIND: Record<BackgroundKind | 'none', ReactNode> = {
	none: null,
	color: <rect width="64" height="40" opacity="0.4" />,
	image: (
		<g opacity="0.4">
			<circle cx="47" cy="12" r="4" />
			<path d="M0 34 18 18 32 30 44 22 64 36V40H0Z" />
		</g>
	),
	video: <path d="M27 12 41 20 27 28Z" opacity="0.6" />,
	web: (
		<g opacity="0.4">
			<path d="M0 0H64V8H0Z" />
			<path d="M34 16H56V18H34ZM34 22H56V24H34ZM34 28H48V30H34Z" />
		</g>
	)
};
const picture = (kind: BackgroundKind | 'none') => (
	<ScreenPicture>
		{BEHIND[kind]}
		<path d="M6 12H20V15H6ZM6 18H14V20H6Z" />
	</ScreenPicture>
);
const KINDS: { value: BackgroundKind | 'none'; label: string; help: string; picture: ReactNode }[] =
	[
		{
			value: 'none',
			label: 'None',
			help: 'Your desktop wallpaper shows behind the widgets.',
			picture: picture('none')
		},
		...BACKGROUND_KINDS.map((value) => ({
			value,
			label: KIND_LABELS[value],
			help: KIND_HELP[value],
			picture: picture(value)
		}))
	];
const FITS = BACKGROUND_FITS.map((value) => ({ value, label: FIT_LABELS[value] }));

function Percent({
	name,
	value,
	onChange
}: {
	name: string;
	value: number;
	onChange: (value: number) => void;
}) {
	return (
		<Field label={name}>
			<Range
				readout={`${Math.round(value * 100)}%`}
				min={0}
				max={1}
				step={0.05}
				value={value}
				onChange={(e) => onChange(Number(e.currentTarget.value))}
			/>
		</Field>
	);
}

export default function BackgroundPanel({
	bg,
	wallpaperFiles,
	refreshWallpapers,
	patchBg,
	setBgKind,
	clearBg,
	autoTheme,
	onClearTokens,
	picker
}: Props) {
	const files = wallpaperFiles.map((f) => ({ value: f, label: f }));
	// A file that has since left the folder is still the current choice, so it stays visible.
	if (bg?.src && !wallpaperFiles.includes(bg.src)) files.unshift({ value: bg.src, label: bg.src });
	return (
		<>
			<Head title="Background">{picker}</Head>
			<Note>
				Shown behind this monitor’s widgets when the widget layer sits below windows (Settings).
			</Note>
			<Radios
				label="Type"
				value={bg?.kind ?? 'none'}
				options={KINDS}
				onChange={(kind) => (kind === 'none' ? clearBg() : setBgKind(kind))}
			/>

			{bg?.kind === 'color' && (
				<Field label="Color">
					<input
						type="color"
						className="st-bg-color"
						value={/^#[0-9a-fA-F]{6}$/.test(bg.src ?? '') ? bg.src : '#0b0b0e'}
						onChange={(e) => patchBg({ src: e.currentTarget.value })}
					/>
				</Field>
			)}

			{bg?.kind === 'web' && (
				<Field label="Address">
					<Input
						defaultValue={bg.src ?? ''}
						key={bg.src ?? ''}
						placeholder="https://"
						onBlur={(e) => {
							const src = e.currentTarget.value.trim();
							if (src !== (bg.src ?? '')) patchBg({ src });
						}}
					/>
				</Field>
			)}

			{bg && isMediaKind(bg.kind) && (
				<>
					{files.length > 0 && (
						<Field label="File">
							<Select
								aria-label="File"
								value={bg.src ?? ''}
								options={files}
								placeholder="Choose a file"
								onChange={(src) => patchBg({ src })}
							/>
						</Field>
					)}
					{wallpaperFiles.length === 0 && (
						<Note>No files yet. Open the folder and add an image or video.</Note>
					)}
					<Field label="Fit">
						<Select
							aria-label="Fit"
							value={bg.fit ?? 'cover'}
							options={FITS}
							onChange={(fit) => patchBg({ fit: fit as BackgroundFit })}
						/>
					</Field>
				</>
			)}

			{bg?.kind === 'video' && (
				<>
					<Field label="Muted">
						<Switch
							checked={bg.mute ?? true}
							onChange={(e) => patchBg({ mute: e.currentTarget.checked })}
						/>
					</Field>
					<Field label="Loop">
						<Switch
							checked={bg.loop ?? true}
							onChange={(e) => patchBg({ loop: e.currentTarget.checked })}
						/>
					</Field>
				</>
			)}

			{bg && (
				<>
					<Percent
						name="Opacity"
						value={bg.opacity ?? 1}
						onChange={(opacity) => patchBg({ opacity })}
					/>
					<Percent name="Dim" value={bg.dim ?? 0} onChange={(dim) => patchBg({ dim })} />
				</>
			)}

			{bg?.kind === 'image' && bg.src && autoTheme && (
				<Section title="Match widget colors">
					<Note>Takes a readable accent and text color from this image.</Note>
					<Actions>
						<Action
							onClick={() => void autoTheme.run()}
							disabled={autoTheme.busy}
							aria-busy={autoTheme.busy}
						>
							{autoTheme.busy ? 'Reading…' : 'Use image colors'}
						</Action>
						{onClearTokens && (
							<Action
								tone="quiet"
								onClick={() => {
									onClearTokens();
									autoTheme.resetStatus();
								}}
							>
								Reset colors
							</Action>
						)}
					</Actions>
					{autoTheme.status === 'done' && <Note tone="ok">Applied to your widgets.</Note>}
					{autoTheme.status === 'fail' && (
						<Note tone="error">Couldn’t read the image’s colors.</Note>
					)}
				</Section>
			)}

			{bg && (
				<Actions>
					{isMediaKind(bg.kind) && (
						<>
							<Action
								title="Open the wallpapers folder to add images and videos"
								onClick={() => openWallpapersDir()}
							>
								Open folder
							</Action>
							<Action onClick={refreshWallpapers}>Refresh files</Action>
						</>
					)}
					<Action tone="danger" onClick={clearBg}>
						Remove background
					</Action>
				</Actions>
			)}
		</>
	);
}
