// Draws a theme's own effect behind the widgets, over the monitor's picture. It fills its parent and
// marks it with `data-shader` once it draws. An effect that can't run, loses the graphics card or stays
// too slow is taken down (effectState.ts says for how long), and the theme shows without it.
//
// A still effect, or any of them under reduced motion, draws one frame and rests until something changes.
import { useEffect, useRef } from 'react';
import { sensorShare, type Effect } from '../../core/effect';
import { LOST, staysTooSlow, tooSlow, withSample, type TroubleEvent } from '../../core/effectGuard';
import {
	brightnessUnder,
	effectBoxes,
	effectTime,
	roomAround,
	sameBoxes,
	toneFor,
	type Box,
	type Picture,
	type Tone
} from '../../core/effectScene';
import { GLASS_CORNER, GLASS_MARGIN, type GlassStyle } from '../../core/glass';
import { drawSize, effectScale, type GpuLimits } from '../../core/gpuLimits';
import { currentWindowLabel } from '../../bridge/studioWindow';
import { useTelemetryHub } from '../telemetryContext';
import { EffectRenderer, type EffectFrame } from './effectRenderer';
import { beginTrial, endTrial, failEffect, reportTrouble } from './effectState';
import { glassItems } from './glassItems';
import { frameLoop } from './frameLoop';
import { loadPicture, paintPicture, samplePicture, type LoadedPicture } from './picture';
import { registerStill } from './stills';
import { setTone } from './tone';
import './ShaderLayer.css';

/** Looking up where the widgets are costs layout, and they rarely move. */
const LOOK_EVERY = 250;
/** Even a still effect follows the time of day. */
const HOUR_EVERY = 5 * 60_000;
/** How often a frame is timed. Waiting for the graphics card has a price of its own. */
const TIME_EVERY = 1000;
/** A still effect is drawn again when a reading moved this far. */
const READING_STEP = 0.02;
const [COLS, ROWS] = [32, 18];

type Settings = {
	effect: Effect;
	limits: GpuLimits;
	/** Draw the picture as well, where the page does not show it. */
	solid: boolean;
};
export type EffectLayerProps = Settings & {
	/** null = can't be read, undefined = not known yet. */
	picture: Picture | null | undefined;
	/** Draw only behind the widgets with this glass, and leave the look of the page to its theme. */
	glass?: GlassStyle;
};

/** The boxes that count: the outermost group around each widget, else the widget itself. */
function boxesIn(root: Element): Element[] {
	const found = new Set<Element>();
	for (const widget of root.querySelectorAll('[data-w]:not([data-type="spacer"])')) {
		if (!widget.checkVisibility({ visibilityProperty: true })) continue;
		let box: Element = widget;
		for (let up = widget.parentElement; up && up !== root; up = up.parentElement)
			if (up.hasAttribute('data-group')) box = up;
		found.add(box);
	}
	return [...found];
}

export default function EffectLayer({ effect, limits, picture, solid, glass }: EffectLayerProps) {
	const ref = useRef<HTMLCanvasElement>(null);
	const hub = useTelemetryHub();
	const first = useRef(effect);
	const layer = useRef<{
		update: (next: Settings) => void;
		show: (picture: LoadedPicture | null) => void;
	}>(null);

	// The parent gives another program another key, so the first effect stays the one that is drawn.
	useEffect(() => {
		const canvas = ref.current!;
		const root = canvas.parentElement!;
		const label = currentWindowLabel();
		const { hash, sensors } = first.current;
		let darkGlass = true;
		let renderer: EffectRenderer;
		beginTrial(label, hash);
		try {
			renderer = new EffectRenderer(canvas, first.current);
		} catch (error) {
			failEffect(hash, error instanceof Error ? error.message : String(error));
			return;
		} finally {
			endTrial(label);
		}
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
		const owner = {};
		let settings: Settings | null = null;
		let paper: LoadedPicture | null | undefined;
		let painted = ''; // the size the picture was last painted at
		let sample: ArrayLike<number> | null = null;
		let widgets: Box[] | null = null; // in the canvas's own CSS pixels
		let tone: Tone | null = null;
		let pointer: [number, number] | null = null;
		let goals = sensors.map(() => 0);
		let readings = goals;
		let drawnAt = 0;
		let tried = false;
		let timedAt = 0;
		let samples: number[] = [];
		let frame: EffectFrame | null = null;

		const giveUp = (event: TroubleEvent, why: string) => {
			stop();
			reportTrouble(hash, event, why);
		};
		const slow = (ms: number) => giveUp('slow', `It is too slow: ${Math.round(ms)} ms per frame.`);
		const shares = (boxes: Box[]): Box[] => {
			const { clientWidth: w, clientHeight: h } = canvas;
			return boxes.map((b) => ({ x: b.x / w, y: b.y / h, w: b.w / w, h: b.h / h }));
		};
		/** Where the widgets are. Returns whether that changed. */
		const look = (): boolean => {
			const view = canvas.getBoundingClientRect();
			if (!view.width || !view.height) return false;
			// Studio shows the stage zoomed out; back to the stage's own pixels.
			const k = canvas.clientWidth / view.width;
			const items = glass ? glassItems(root).filter(({ style }) => style === glass) : null;
			const dark = items?.[0]?.dark ?? true;
			const toned = dark !== darkGlass;
			darkGlass = dark;
			const onPage = items?.map(({ box }) => new DOMRect(box.x, box.y, box.w, box.h));
			const found = (onPage ?? boxesIn(root).map((el) => el.getBoundingClientRect())).map(
				(r): Box => {
					return {
						x: (r.left - view.left) * k,
						y: (r.top - view.top) * k,
						w: r.width * k,
						h: r.height * k
					};
				}
			);
			const next = effectBoxes(found, settings!.effect.merged);
			if (widgets && sameBoxes(next, widgets)) return toned;
			widgets = next;
			if (glass) return true;
			tone = sample ? toneFor(brightnessUnder(sample, COLS, ROWS, shares(widgets)), tone) : null;
			setTone(owner, tone);
			return true;
		};

		const draw = (now: number): boolean => {
			const view = canvas.getBoundingClientRect();
			// Nothing to draw on (a hidden page) or with yet: a change wakes it.
			if (!settings || paper === undefined || !view.width || !view.height) return false;
			const { limits, solid, effect } = settings;
			const scale = effectScale(limits.scale, effect.still);
			// The picture keeps the stage's own size, so zooming in Studio does not paint it again.
			const [cw, ch] = [canvas.clientWidth, canvas.clientHeight];
			const own = drawSize(cw, ch, window.devicePixelRatio, scale);
			const size = `${own.w}x${own.h}`;
			if (painted !== size) {
				painted = size;
				const picture = paper && paintPicture(paper, own.w, own.h, own.w / cw);
				renderer.setPicture(picture);
				sample = picture && samplePicture(picture, COLS, ROWS);
				widgets = null;
			}
			if (!widgets) look();
			const still = effect.still || reduced.matches;
			// Slow enough that a busy moment is not seen as a jump.
			const follow = still || !frame ? 1 : Math.min(1, (now - drawnAt) / 4000);
			readings = readings.map((r, i) => r + (goals[i] - r) * follow);
			drawnAt = now;
			const style = getComputedStyle(root);
			const radius = (name: string) => parseFloat(style.getPropertyValue(name));
			const clock = new Date();
			frame = {
				time: still ? 100 : effectTime(clock.getTime()),
				hour: clock.getHours() + clock.getMinutes() / 60,
				light: glass ? !darkGlass : tone === 'light',
				solid,
				width: cw,
				// The shader adds half its margin to the corner.
				corner: glass
					? GLASS_CORNER - GLASS_MARGIN / 2
					: radius('--np-effect-corner') || radius('--np-radius') || 0,
				pointer,
				widgets: shares(widgets ?? []),
				room: roomAround(widgets ?? [], cw, ch),
				sensors: readings,
				values: effect.values
			};
			const { w, h } = drawSize(view.width, view.height, window.devicePixelRatio, scale);
			if (!tried) {
				tried = true;
				beginTrial(label, hash);
				const ms = renderer.trial(frame, w, h);
				endTrial(label);
				if (typeof ms === 'string') {
					giveUp(renderer.lost ? 'lost' : 'slow', ms);
					return false;
				}
				if (tooSlow(ms)) {
					slow(ms);
					return false;
				}
				if (!glass) root.dataset.shader = 'custom';
			}
			if (now - timedAt < TIME_EVERY) renderer.draw(frame, w, h);
			else {
				timedAt = now;
				samples = withSample(samples, renderer.time(frame, w, h));
				if (staysTooSlow(samples)) {
					slow(Math.min(...samples));
					return false;
				}
			}
			return !still;
		};
		const { wake, end } = frameLoop(() => {
			const own = parseFloat(getComputedStyle(root).getPropertyValue('--fx-fps'));
			return Math.min(settings?.limits.fps ?? 60, own > 0 ? own : 60);
		}, draw);

		let timer = 0;
		const moved = () => {
			timer ||= window.setTimeout(() => {
				timer = 0;
				if (settings && paper !== undefined && look()) wake();
			}, LOOK_EVERY);
		};
		const lost = (e: Event) => {
			e.preventDefault();
			giveUp('lost', LOST);
		};
		const point = (e: PointerEvent) => {
			const box = canvas.getBoundingClientRect();
			if (box.width && box.height)
				pointer = [(e.clientX - box.left) / box.width, 1 - (e.clientY - box.top) / box.height];
		};
		const leave = () => {
			pointer = null;
		};
		const watcher = new MutationObserver(moved);
		watcher.observe(root, { subtree: true, childList: true, attributeFilter: ['style', 'class'] });
		const size = new ResizeObserver(wake);
		size.observe(canvas);
		const hourly = window.setInterval(wake, HOUR_EVERY);
		const releases = sensors.map((id, i) => {
			const read = () => {
				const share = sensorShare(id, hub.sensor(id).getSnapshot());
				if (share === null) return;
				const far = Math.abs(share - goals[i]) >= READING_STEP;
				// Small steps add up: what is compared is the value last drawn, not the last one read.
				if (far || !settings?.effect.still)
					goals = goals.map((goal, j) => (j === i ? share : goal));
				if (far) wake();
			};
			read();
			return hub.sensor(id).subscribe(read);
		});
		const forget = registerStill(canvas, () => {
			if (frame) renderer.draw(frame, canvas.width, canvas.height);
		});
		const events: [EventTarget, string, EventListener][] = [
			[document, 'visibilitychange', wake],
			[reduced, 'change', wake],
			[canvas, 'webglcontextlost', lost],
			[root, 'pointermove', point as EventListener],
			[root, 'pointerleave', leave]
		];
		for (const [target, name, listener] of events) target.addEventListener(name, listener);

		layer.current = {
			update(next) {
				settings = next;
				widgets = null; // the change can be which widgets have glass, or how light the text on it is
				wake();
			},
			show(next) {
				paper = next;
				painted = '';
				tone = null;
				wake();
			}
		};

		let running = true;
		function stop() {
			if (!running) return;
			running = false;
			layer.current = null;
			end();
			clearTimeout(timer);
			clearInterval(hourly);
			watcher.disconnect();
			size.disconnect();
			forget();
			for (const release of releases) release();
			for (const [target, name, listener] of events) target.removeEventListener(name, listener);
			setTone(owner, null);
			if (!glass) delete root.dataset.shader;
		}
		return () => {
			stop();
			renderer.dispose();
		};
	}, [hub, glass]);

	useEffect(
		() => layer.current?.update({ limits, solid, effect }),
		[hub, glass, limits, solid, effect]
	);
	useEffect(() => {
		if (picture === undefined) return;
		let stale = false;
		void loadPicture(picture).then((loaded) => {
			if (!stale) layer.current?.show(loaded);
		});
		return () => {
			stale = true;
		};
	}, [hub, glass, picture]);
	return <canvas ref={ref} className="shader-layer" aria-hidden="true" />;
}
