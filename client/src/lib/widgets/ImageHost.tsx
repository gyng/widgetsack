// Container (AGENTS.md §6) for the Image widget: resolves the configured source to a URL the webview
// can render, then feeds the presentational ImageWidget. A direct URL (https / data / asset / …) is
// used as-is; a bare filename is resolved against the app's wallpapers/ folder via the asset protocol
// (reusing overlay.ts's wallpaperAssetUrl). Registered as `image` in registry.tsx.
import { useEffect, useState } from 'react';
import ImageWidget from './meters/ImageWidget';
import { isDirectUrl } from '../core/imageSrc';
import { pictureAt, pictures, slideMs } from '../core/slideshow';
import { listWallpapers, wallpaperAssetUrl } from '../overlay';
import { useNow } from './useNow';

type Props = {
	src?: string;
	fit?: string;
	alt?: string;
	/** Show the pictures of the wallpapers folder in turn instead of `src`. */
	slideshow?: boolean;
	every?: number;
	shuffle?: boolean;
};

export default function ImageHost({ slideshow, every, shuffle = false, ...image }: Props) {
	return slideshow ? (
		<Slideshow every={slideMs(every)} shuffle={shuffle} {...image} />
	) : (
		<Picture {...image} />
	);
}

function Slideshow({ every, shuffle, ...image }: Props & { every: number; shuffle: boolean }) {
	const [names, setNames] = useState<string[] | null>(null);
	const now = useNow(every);
	// Read again with each picture, so that a new file joins in.
	useEffect(() => {
		let alive = true;
		void listWallpapers().then((files) => {
			if (!alive) return;
			const next = pictures(files);
			setNames((before) => (String(before) === String(next) ? before : next));
		});
		return () => {
			alive = false;
		};
	}, [now]);
	if (names === null) return null;
	const src = pictureAt(names, now, every, shuffle);
	return <Picture {...image} src={src} empty="No pictures in the wallpapers folder" />;
}

function Picture({
	src = '',
	fit = 'contain',
	alt = '',
	empty
}: Pick<Props, 'src' | 'fit' | 'alt'> & { empty?: string }) {
	const s = (src ?? '').trim();
	// The synchronous cases (empty, or a direct URL) resolve during render; `null` means the source is
	// a bare filename that needs the async wallpapers/ lookup below.
	const direct = !s ? '' : isDirectUrl(s) ? s : null;
	const [resolved, setResolved] = useState<{ src: string; url: string } | null>(null);

	useEffect(() => {
		if (direct !== null) return; // handled during render
		// A bare filename → resolve against the wallpapers/ folder (best-effort; empty on failure).
		let alive = true;
		void wallpaperAssetUrl(s).then((u) => {
			if (alive) setResolved({ src: s, url: u });
		});
		return () => {
			alive = false;
		};
	}, [direct, s]);

	return (
		<ImageWidget
			url={direct ?? (resolved?.src === s ? resolved.url : '')}
			fit={fit}
			alt={alt}
			empty={empty}
		/>
	);
}
