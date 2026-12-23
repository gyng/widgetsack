// A picture of a page can leave out what WebGL drew: the browser may drop that buffer once it is on
// screen. So just before Studio is captured, each running layer draws once more and lays an ordinary
// copy over itself for a moment.
const layers = new Map<HTMLCanvasElement, () => void>();
const HOLD = 3000;

/** `draw` must draw the current frame at once. Returns the unregister function. */
export function registerStill(canvas: HTMLCanvasElement, draw: () => void): () => void {
	layers.set(canvas, draw);
	return () => void layers.delete(canvas);
}

export function holdStills(): void {
	for (const [canvas, draw] of layers) {
		if (!canvas.width || !canvas.clientWidth || canvas.style.visibility) continue;
		draw();
		const copy = document.createElement('canvas');
		copy.width = canvas.width;
		copy.height = canvas.height;
		copy.className = canvas.className;
		copy.getContext('2d')!.drawImage(canvas, 0, 0);
		canvas.after(copy);
		canvas.style.visibility = 'hidden';
		setTimeout(() => {
			canvas.style.visibility = '';
			copy.remove();
		}, HOLD);
	}
}
