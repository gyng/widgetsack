// Loads the pictures that lie under an effect and paints them on one canvas, as the page shows
// them. What to load and where it goes is decided in core/effectScene.ts.
import { desktopPicture } from '../../bridge/desktopPicture';
import {
	DESKTOP_WIDTH,
	placePicture,
	type Picture,
	type PictureLayer
} from '../../core/effectScene';

export type LoadedPicture = { layers: [PictureLayer, HTMLImageElement | null][]; dim: number };

async function loadImage(src: string): Promise<HTMLImageElement> {
	const image = new Image();
	image.crossOrigin = 'anonymous'; // or the pixels could not go to the graphics card
	image.src = src;
	await image.decode();
	return image;
}

/** null when an image can't be loaded: the effect is then drawn as over an unknown picture. */
export async function loadPicture(picture: Picture | null): Promise<LoadedPicture | null> {
	if (!picture) return null;
	try {
		const layers = await Promise.all(
			picture.layers.map(async (layer): Promise<[PictureLayer, HTMLImageElement | null]> => {
				if (layer.kind === 'color') return [layer, null];
				try {
					return [layer, await loadImage(layer.src)];
				} catch (error) {
					const again = layer.desktop && (await desktopPicture(DESKTOP_WIDTH));
					if (!again) throw error;
					return [layer, await loadImage(again)];
				}
			})
		);
		return { layers, dim: picture.dim };
	} catch (error) {
		console.warn(`[shader] The picture could not be read: ${String(error)}`);
		return null;
	}
}

/** `unit` = canvas pixels per CSS pixel, for the fits that keep an image at its own size. */
export function paintPicture(
	picture: LoadedPicture,
	w: number,
	h: number,
	unit: number
): HTMLCanvasElement {
	const canvas = document.createElement('canvas');
	canvas.width = w;
	canvas.height = h;
	const c = canvas.getContext('2d')!;
	c.fillStyle = '#808080';
	c.fillRect(0, 0, w, h);
	for (const [layer, image] of picture.layers) {
		c.globalAlpha = layer.opacity;
		if (layer.kind === 'color') {
			c.fillStyle = layer.color;
			c.fillRect(0, 0, w, h);
			continue;
		}
		const at = placePicture(layer.fit, image!.naturalWidth, image!.naturalHeight, w, h, unit);
		if (layer.fit === 'tile') {
			c.save();
			c.scale(unit, unit);
			c.fillStyle = c.createPattern(image!, 'repeat')!;
			c.fillRect(0, 0, w / unit, h / unit);
			c.restore();
		} else c.drawImage(image!, at.x, at.y, at.w, at.h);
	}
	c.globalAlpha = picture.dim;
	c.fillStyle = '#000';
	c.fillRect(0, 0, w, h);
	return canvas;
}

/** A small copy to judge brightness from. */
export function samplePicture(picture: HTMLCanvasElement, cols: number, rows: number) {
	const canvas = document.createElement('canvas');
	canvas.width = cols;
	canvas.height = rows;
	const c = canvas.getContext('2d', { willReadFrequently: true })!;
	c.imageSmoothingQuality = 'high';
	c.drawImage(picture, 0, 0, cols, rows);
	return c.getImageData(0, 0, cols, rows).data;
}
