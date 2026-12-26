import {
	decay,
	fittedWidth,
	LONGEST_GAP_MS,
	settings,
	type Readings
} from '../../core/vectorDisplay';
import { PIXEL_FONT } from '../../core/bundledFonts';
import { face } from '../../core/vectorFaces';
import { radarRadius, smooth } from '../../core/vectorPlots';
import { Pen, tau, type PixelMetrics } from '../../core/vectorStrokes';
import { frameTime, isShown } from './scrollClock';

type Options = ReturnType<typeof settings>;
type Batch = { path: Path2D; light: number; width: number };

// Compile once per sample. Each exposure reuses the paths, including the lettering.
function compile(p: Pen) {
	const groups = new Map<string, Batch>();
	for (const { points, light, width } of p.strokes) {
		const key = light + '/' + width;
		if (!groups.has(key)) groups.set(key, { light, width, path: new Path2D() });
		const path = groups.get(key)!.path;
		path.moveTo(points[0], points[1]);
		for (let i = 2; i < points.length; i += 2) path.lineTo(points[i], points[i + 1]);
	}
	return { groups: [...groups.values()] };
}
type Layer = ReturnType<typeof compile>;
function paint(
	ctx: CanvasRenderingContext2D,
	layer: Layer,
	color: string,
	scale: number,
	gain = 1
) {
	ctx.strokeStyle = color;
	for (const { path, light, width } of layer.groups) {
		const w = Math.max(width, 1 / scale);
		if (light > 0.45 && gain === 1) {
			ctx.globalAlpha = 0.09 * light;
			ctx.lineWidth = w * 3.25;
			ctx.stroke(path);
		}
		ctx.lineWidth = w;
		ctx.globalAlpha = light * gain;
		ctx.stroke(path);
	}
}

const pixelFont = (size: number) => size + 'px "' + PIXEL_FONT + '", sans-serif';

// Paint only on the fixed layer. Round after letterboxing and scaling so the origin
// is a device pixel even when the window is on a fractional-scale display.
function captions(
	ctx: CanvasRenderingContext2D,
	p: Pen,
	ink: string,
	scale: number,
	left: number,
	top: number
) {
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.fillStyle = ctx.strokeStyle = ink;
	for (const { x, y, h, w, light, text, pixel } of p.captions) {
		const center = pixel?.digit;
		const u = Math.round(left + (center ? x + w / 2 : x) * scale);
		const v = Math.round(top + y * scale);
		ctx.textAlign = center ? 'center' : 'left';
		if (pixel) {
			ctx.font = pixelFont(pixel.size);
			ctx.lineWidth = Math.max(1, pixel.size * 0.15);
			ctx.globalAlpha = 0.09 * light;
			ctx.strokeText(text, u, v, w * scale);
		} else ctx.font = h * scale * 1.2 + 'px sans-serif';
		ctx.globalAlpha = light;
		ctx.fillText(text, u, v, w * scale);
	}
}
function glass(ctx: CanvasRenderingContext2D, radar: boolean) {
	const tube = new Path2D();
	if (radar) {
		tube.arc(379, 400, 373, 0, tau);
		tube.roundRect(756, 27, 423, 746, 45);
	} else tube.roundRect(12, 12, 1176, 776, 84);
	const base = ctx.createRadialGradient(480, 275, 15, 600, 400, 720);
	base.addColorStop(0, '#081011');
	base.addColorStop(1, '#000101');
	const shine = ctx.createRadialGradient(297, -480, 0, 297, -480, 970);
	shine.addColorStop(0, '#bedfff00');
	shine.addColorStop(0.53, '#bedfff10');
	shine.addColorStop(0.62, '#bedfff08');
	shine.addColorStop(0.625, '#bedfff03');
	shine.addColorStop(0.8, '#bedfff00');
	return () => {
		ctx.globalAlpha = 1;
		ctx.fillStyle = base;
		ctx.fill(tube);
		ctx.fillStyle = shine;
		ctx.fill(tube);
	};
}

// The wake rotates as one soft image. The beam itself stays at the display resolution.
function wake(sprite: HTMLCanvasElement, tail: string, seconds: number) {
	sprite.width = sprite.height = 384;
	const ctx = sprite.getContext('2d')!;
	ctx.translate(192, 192);
	const disk = new Path2D();
	disk.arc(0, 0, 192, 0, tau);
	const fan = ctx.createConicGradient(-Math.PI / 2, 0, 0);
	for (let i = 0; i <= 64; i++) {
		const f = (i / 64) ** 2;
		const alpha = Math.round(96 * decay(10 * f, seconds));
		fan.addColorStop(1 - f, tail + alpha.toString(16).padStart(2, '0'));
	}
	ctx.fillStyle = fan;
	ctx.fill(disk);
}
function sweep(ctx: CanvasRenderingContext2D, { ink, tail, seconds }: Options) {
	const sprite = document.createElement('canvas');
	const ray = new Pen();
	ray.path([0, 0, 0, -319], 0.86, 2.4);
	ray.dot(0, -319, 5);
	const line = compile(ray);
	return {
		release() {
			sprite.width = 0;
		},
		draw(time: number, scale: number, width: number) {
			const radius = radarRadius(width);
			ctx.save();
			ctx.translate(379, 400);
			ctx.rotate((tau * time) / 10000);
			if (seconds) {
				if (!sprite.width) wake(sprite, tail, seconds);
				ctx.drawImage(sprite, -radius, -radius, 2 * radius, 2 * radius);
			}
			const zoom = radius / 319;
			ctx.scale(zoom, zoom);
			paint(ctx, line, ink, scale * zoom);
			ctx.restore();
		}
	};
}

function sameTrace(a: Pen, b: Pen) {
	return (
		a.strokes.length === b.strokes.length &&
		a.strokes.every(({ points }, i) => {
			const other = b.strokes[i].points;
			return points.length === other.length && points.every((n, j) => n === other[j]);
		})
	);
}

type Scene = { alarm: Layer; trace: Layer; geometry: Pen; x: number };
type Echo = { at: number; layer: Layer };
export function vectorCanvas(
	canvas: HTMLCanvasElement,
	ctx: CanvasRenderingContext2D,
	options: Options,
	onSensorSize?: (size: { w: number; h: number }) => void
) {
	const { display, seconds, ink, tail, fps } = options;
	const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
	const interval = frameTime(fps, 1);
	const cache = document.createElement('canvas');
	cache.width = 0;
	const fixed = cache.getContext('2d')!;
	const background = options.glass ? glass(fixed, display === 'radar') : null;
	const scan = display === 'radar' ? sweep(ctx, options) : null;
	let data: Readings;
	// Measure once at mount and on resize. Subscription and drawing use the same CSS pixels.
	let cw = canvas.clientWidth,
		ch = canvas.clientHeight;
	onSensorSize?.({ w: cw, h: ch });
	let timer: ReturnType<typeof setTimeout>;
	let scene: Scene | undefined;
	let pending = false;
	let disposed = false;
	let pixelReady = false;
	async function loadLettering() {
		let fonts: FontFace[];
		try {
			fonts = await document.fonts.load(pixelFont(26));
		} catch {
			// The stroke face stays usable if the webview cannot load the bundled font.
			return;
		}
		if (disposed || !fonts.length) return;
		pixelReady = true;
		pending = true;
		draw();
	}
	function widthOf(text: string, size: number) {
		fixed.font = pixelFont(size);
		return fixed.measureText(text).width;
	}
	let last = -Infinity;
	let start = 0;
	let from: number[] | undefined;
	const echoes: Echo[] = [];
	function reset() {
		clearTimeout(timer);
		cache.width = 0;
		scan?.release();
		scene = undefined;
		from = undefined;
		echoes.length = 0;
		last = -Infinity;
	}
	function draw() {
		clearTimeout(timer);
		if (document.visibilityState !== 'visible' || !isShown(canvas) || !cw || !ch) {
			reset();
			return;
		}
		const now = performance.now();
		const animated = !motion.matches;
		if (animated && now - last < interval) {
			timer = setTimeout(draw, Math.ceil(last + interval - now));
			return;
		}
		const w = Math.round(cw * window.devicePixelRatio),
			h = Math.round(ch * window.devicePixelRatio);
		if (canvas.width !== w || canvas.height !== h || !cache.width) {
			reset();
			canvas.width = w;
			canvas.height = h;
			cache.width = w;
			cache.height = h;
		}
		const scale = Math.min(w / 1200, h / 800);
		const width = fittedWidth(cw, ch);
		const left = (w - 1200 * scale) / 2,
			top = (h - 800 * scale) / 2;
		const fading = animated && seconds > 0;
		if (!scene || pending) {
			fixed.setTransform(1, 0, 0, 1, 0, 0);
			const metrics: PixelMetrics | undefined = pixelReady ? { scale, width: widthOf } : undefined;
			const { p, trace, alarm, x } = face(display, data, width, metrics);
			fixed.clearRect(0, 0, w, h);
			fixed.setTransform(scale, 0, 0, scale, left, top);
			fixed.lineCap = fixed.lineJoin = 'round';
			background?.();
			paint(fixed, compile(p), ink, scale);
			captions(fixed, p, ink, scale, left, top);
			if (scene && fading && scene.geometry.strokes.length && !sameTrace(trace, scene.geometry)) {
				from = undefined;
				echoes.push({ at: now, layer: scene.trace });
				if (display === 'scope' && trace.strokes.length) {
					from = scene.geometry.strokes[0].points;
					start = now;
				}
			}
			scene = {
				trace: compile(trace),
				geometry: trace,
				alarm: compile(alarm),
				x
			};
			pending = false;
		}
		last = now;
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		// Replace transparent pixels too, so expired traces disappear even without glass.
		ctx.globalAlpha = 1;
		ctx.globalCompositeOperation = 'copy';
		ctx.drawImage(cache, 0, 0);
		ctx.globalCompositeOperation = 'source-over';
		ctx.setTransform(scale, 0, 0, scale, left, top);
		ctx.lineCap = ctx.lineJoin = 'round';
		if (animated) scan?.draw(now, scale, width);
		if (display === 'scope') ctx.translate(scene.x, 400);
		let live = scene.trace;
		if (from) {
			const f = smooth((now - start) / 700);
			if (f === 1) from = undefined;
			else {
				const target = scene.geometry.strokes[0].points;
				const pen = new Pen();
				pen.path(
					from.map((v, i) => v + (target[i] - v) * f),
					1,
					3.1
				);
				live = compile(pen);
				echoes.push({ at: now, layer: live });
			}
		}
		while (echoes.length && !decay((now - echoes[0].at) / 1000, seconds)) echoes.shift();
		// Keep older shapes at wider intervals while following the newest changes closely.
		if (echoes.length > 12) for (let i = 7; i > 0; i -= 2) echoes.splice(i, 1);
		for (const echo of echoes)
			paint(ctx, echo.layer, tail, scale, 0.45 * decay((now - echo.at) / 1000, seconds));
		paint(ctx, live, ink, scale);
		if (display === 'scope') ctx.translate(-scene.x, -400);
		const pulse = scene.alarm.groups.length > 0;
		if (pulse)
			paint(ctx, scene.alarm, ink, scale, animated ? 0.71 + 0.29 * Math.cos(now * 0.003) : 1);
		if (animated && (scan || from || echoes.length || (pulse && fading))) {
			timer = setTimeout(draw, Math.ceil(scan || from ? interval : Math.max(125, interval)));
		}
	}
	function restart() {
		reset();
		draw();
	}
	const observer = new ResizeObserver(() => {
		const { clientWidth: w, clientHeight: h } = canvas;
		if (w === cw && h === ch) return;
		cw = w;
		ch = h;
		onSensorSize?.({ w, h });
		restart();
	});
	observer.observe(canvas);
	canvas.addEventListener('previewshown', draw);
	document.addEventListener('visibilitychange', restart);
	motion.addEventListener('change', restart);
	if (options.lettering === 'pixel') void loadLettering();
	return {
		update(next: Readings) {
			if (
				data?.timestamp != null &&
				next.timestamp != null &&
				next.timestamp - data.timestamp > LONGEST_GAP_MS
			)
				reset();
			data = next;
			pending = true;
			draw();
		},
		dispose() {
			disposed = true;
			reset();
			observer.disconnect();
			canvas.removeEventListener('previewshown', draw);
			document.removeEventListener('visibilitychange', restart);
			motion.removeEventListener('change', restart);
		}
	};
}
