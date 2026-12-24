// Turns any picture the page can draw into a menu bar icon: a small square PNG.
import { isGlyph } from '../core/menuBar';

/** Twice the 18 points of the menu bar, for sharp displays. */
const SIDE = 36;

/** Rejects when the picture cannot be read. `tint`: it is one color, so the menu bar's suits it. */
export async function menuBarImage(source: Blob): Promise<{ image: string; tint: boolean }> {
	const url = URL.createObjectURL(source);
	try {
		const picture = new Image();
		picture.src = url;
		await picture.decode();
		const { naturalWidth: w, naturalHeight: h } = picture;
		if (!w || !h) throw new Error('it has no size');
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = SIDE;
		const draw = canvas.getContext('2d')!;
		draw.imageSmoothingQuality = 'high';
		const scale = SIDE / Math.max(w, h);
		draw.drawImage(picture, (SIDE - w * scale) / 2, (SIDE - h * scale) / 2, w * scale, h * scale);
		return {
			image: canvas.toDataURL('image/png'),
			tint: isGlyph(draw.getImageData(0, 0, SIDE, SIDE).data)
		};
	} catch (err) {
		throw new Error(`The picture can't be read: ${err instanceof Error ? err.message : err}`);
	} finally {
		URL.revokeObjectURL(url);
	}
}

/** The same from an agent's text: SVG code, or an image data URL. */
export const menuBarImageFrom = async (text: string): Promise<{ image: string; tint: boolean }> =>
	menuBarImage(
		text.startsWith('data:') ? dataBlob(text) : new Blob([text], { type: 'image/svg+xml' })
	);

function dataBlob(url: string): Blob {
	const [head, data] = [url.slice(5, url.indexOf(',')), url.slice(url.indexOf(',') + 1)];
	const bytes = head.endsWith(';base64') ? atob(data) : decodeURIComponent(data);
	return new Blob([Uint8Array.from(bytes, (c) => c.charCodeAt(0))], { type: head.split(';')[0] });
}
