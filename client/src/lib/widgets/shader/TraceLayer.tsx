// Draws the widgets' shapes with a shader, on a canvas behind them. It fills its parent and marks it with
// `data-shader` while it runs; the theme hides the plain shapes only under that mark, so without WebGL2,
// or while the GPU context is lost, the same theme shows them again.
//
// The scope look is drawn only while something moves or a trail is still fading, then rests until the
// next change. Overdrive never rests. Both keep to the user's limits, and to `--fx-fps` if the theme sets it.
import { useEffect, useRef } from 'react';
import {
	lightLeft,
	packSegments,
	sparkPaths,
	stepSparks,
	stillGlowing,
	type Spark,
	type TraceKind,
	type TracePath
} from '../../core/traceScene';
import { LOST } from '../../core/effectGuard';
import { drawSize, type GpuLimits } from '../../core/gpuLimits';
import { collectPaths } from './collect';
import { reportTrouble } from './effectState';
import { frameLoop } from './frameLoop';
import { MAX_WAVES, ShaderRenderer, type Wave } from './renderer';
import { registerStill } from './stills';
import { TRACE_EVENT } from './traces';
import './ShaderLayer.css';

/** Reading the page costs layout: at most this often, in ms. Dragging still looks continuous. */
const READ_EVERY = 33;

export default function TraceLayer({ kind, limits }: { kind: TraceKind; limits: GpuLimits }) {
	const ref = useRef<HTMLCanvasElement>(null);
	const limitsRef = useRef(limits);
	const changed = useRef<() => void>(() => undefined);
	useEffect(() => {
		limitsRef.current = limits;
		changed.current();
	}, [limits]);
	useEffect(() => {
		const canvas = ref.current!;
		const root = canvas.parentElement!;
		let renderer: ShaderRenderer;
		try {
			renderer = new ShaderRenderer(canvas, kind);
		} catch (error) {
			console.warn(`[shader] ${kind}: ${String(error)}. Showing the plain style.`);
			return;
		}
		root.dataset.shader = kind;

		const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
		let paths: TracePath[] = [];
		let segments = packSegments([]);
		let sparks: Spark[] = [];
		let waves: Wave[] = [];
		let pointer: [number, number] | null = null;
		let look = {
			persistence: 0,
			glow: 0,
			intensity: 1,
			atmosphere: 1,
			sparks: 0,
			fps: 60,
			width: 1
		};
		let dirty = true;
		let changedAt = 0;
		let readAt = -Infinity;
		let drawnAt = 0;

		const read = (now: number) => {
			const box = canvas.getBoundingClientRect();
			if (!box.width || !box.height) return false;
			const size = drawSize(
				box.width,
				box.height,
				window.devicePixelRatio,
				limitsRef.current.scale
			);
			renderer.resize(size.w, size.h);
			const style = getComputedStyle(root);
			const number = (name: string, fallback: number) => {
				const value = parseFloat(style.getPropertyValue(name));
				return Number.isFinite(value) ? value : fallback;
			};
			look = {
				persistence: calm.matches ? 0 : number('--scope-fade', 0.7),
				glow: number('--scope-glow', 4) / 4,
				intensity: number('--fx-intensity', 1),
				atmosphere: number('--fx-atmosphere', 1),
				sparks: number('--fx-sparks', 0),
				fps: number('--fx-fps', 60),
				// Studio shows the stage zoomed out: the beam shrinks with it, down to one pixel.
				width: Math.max(1, 1.4 * size.ratio * (box.width / canvas.clientWidth))
			};
			paths = collectPaths(root, canvas);
			segments = packSegments(paths);
			readAt = now;
			changedAt = now;
			dirty = false;
			return true;
		};

		const resting = () => kind !== 'overdrive' || calm.matches;
		const draw = (now: number) => {
			if (dirty && now - readAt >= READ_EVERY && !read(now)) return false; // hidden: a change wakes it
			const dt = Math.min(0.1, (now - drawnAt) / 1000);
			drawnAt = now;
			const time = now / 1000;
			let drawn = segments;
			if (!resting()) {
				sparks = stepSparks(sparks, paths, look.sparks, dt, Math.random);
				drawn = packSegments([...paths, ...sparkPaths(sparks, dt)]);
				waves = waves.filter((wave) => time - wave.at < 2);
			}
			const more = !resting() || dirty || stillGlowing((now - changedAt) / 1000, look.persistence);
			renderer.draw({
				...look,
				segments: drawn,
				keep: more ? lightLeft(dt, look.persistence) : 0, // the frame that stays up has no residue
				time: resting() ? 0 : time,
				pointer: pointer ?? [0.5 + 0.4 * Math.sin(time * 0.11), 0.8 + 0.15 * Math.cos(time * 0.17)],
				waves
			});
			return more;
		};
		const { wake, end } = frameLoop(() => Math.min(limitsRef.current.fps, look.fps), draw);

		const change = () => {
			dirty = true;
			wake();
		};
		const move = (e: PointerEvent) => {
			const box = canvas.getBoundingClientRect();
			if (box.width)
				pointer = [(e.clientX - box.left) / box.width, 1 - (e.clientY - box.top) / box.height];
		};
		const press = (e: PointerEvent) => {
			move(e);
			if (pointer)
				waves = [...waves, { x: pointer[0], y: pointer[1], at: performance.now() / 1000 }].slice(
					-MAX_WAVES
				);
		};
		const lost = (e: Event) => {
			e.preventDefault();
			stop();
			reportTrouble(kind, 'lost', LOST, false);
		};

		// Style and attribute edits are how every meter moves; the theme's own <style> is outside `root`.
		const watcher = new MutationObserver(change);
		watcher.observe(root, { subtree: true, childList: true, attributes: true });
		const head = new MutationObserver(change);
		head.observe(document.head, { subtree: true, childList: true, characterData: true });
		const size = new ResizeObserver(change);
		size.observe(canvas);
		const events: [EventTarget, string, EventListener][] = [
			[root, TRACE_EVENT, change],
			[root, 'transitionend', change], // a color that faded says nothing until it is done
			[document, 'visibilitychange', change],
			[calm, 'change', change],
			[canvas, 'webglcontextlost', lost]
		];
		if (kind === 'overdrive')
			events.push(
				[root, 'pointermove', move as EventListener],
				[root, 'pointerdown', press as EventListener]
			);
		for (const [target, name, listener] of events) target.addEventListener(name, listener);
		const forget = registerStill(canvas, () => draw(performance.now()));
		wake();

		changed.current = change;
		let running = true;
		function stop() {
			if (!running) return;
			running = false;
			end();
			changed.current = () => undefined;
			forget();
			watcher.disconnect();
			head.disconnect();
			size.disconnect();
			for (const [target, name, listener] of events) target.removeEventListener(name, listener);
			delete root.dataset.shader;
		}
		return () => {
			stop();
			renderer.dispose();
		};
	}, [kind]);
	return <canvas ref={ref} className="shader-layer" aria-hidden="true" />;
}
