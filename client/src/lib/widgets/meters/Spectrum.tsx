// Self-sourcing audio spectrum meter (binds:'none'). Unlike the SVG meters it renders to a <canvas>,
// driven imperatively — at up to 60 fps with dozens of bars, re-running React reconciliation per
// frame (the Sparkline pattern) would be the wrong tool. It reads the spectrum source from context
// — the documented self-sourcing exception, like Cpu.tsx reads the telemetry hub — and never touches
// Tauri directly. The draw is PUSH-driven: it paints on each frame the source pushes (over the Tauri
// Channel), NOT in a requestAnimationFrame loop. That matters because the overlay is an always-on-top
// transparent window whose rAF the compositor can throttle, which would stall a pull-loop. Modes:
// 'bars', 'mirror' (bars from the middle), 'line', 'ring', 'wave' (the sound's own shape) and
// 'spectrogram' (scrolling heatmap). Pure draw math lives in spectrumMath.ts.
import { useContext, useEffect, useRef } from 'react';
import { SpectrumContext } from '../spectrumContext';
import type { SpectrumFrame } from '../../audio/source';
import {
	groupBands,
	levelled,
	linePoints,
	loudestOf,
	loudestWave,
	magnitudeColor,
	mirrored,
	pipPositions,
	ringSpokes,
	sinkCaps,
	spectrumBars,
	SPECTRUM_FMAX,
	SPECTRUM_FMIN
} from './spectrumMath';
import './Spectrum.css';

type Props = {
	mode?: 'bars' | 'mirror' | 'line' | 'ring' | 'wave' | 'spectrogram';
	/** Caps that stay for a moment where a bar was. */
	peaks?: boolean;
	/** Fill the height whatever the volume. */
	autoLevel?: boolean;
	bars?: number;
	gap?: number;
	color?: string;
	device?: string;
	scale?: string;
	pips?: boolean;
};

const FALLBACK_COLOR = 'rgb(119, 196, 211)';
// Decade gridline markers (Hz) for the frequency-pips overlay.
const PIP_FREQS = [100, 1000, 10000];
const PIP_LINE = 'rgba(255, 255, 255, 0.16)';
const PIP_TEXT = 'rgba(255, 255, 255, 0.5)';

export default function Spectrum({
	mode = 'bars',
	bars = 48,
	gap = 0.15,
	color,
	device = '',
	scale = 'log',
	pips = false,
	peaks = false,
	autoLevel = false
}: Props) {
	const source = useContext(SpectrumContext);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	// Live config read by the draw without re-subscribing the stream. `device`/`scale` are NOT here —
	// they're effect deps, so changing them re-acquires the stream for the new config.
	// Written in a commit effect (not during render) so the draw callbacks read the latest values.
	const cfg = useRef({ mode, bars, gap, color, pips, peaks, autoLevel });
	useEffect(() => {
		cfg.current = { mode, bars, gap, color, pips, peaks, autoLevel };
	});

	const view = mode === 'wave' ? 'wave' : '';
	useEffect(() => {
		const canvas = canvasRef.current;
		if (!source || !canvas) return;
		// One subscription per meter to the stream for ITS device + scale: meters configured differently
		// each get their own stream instead of the last-started config winning.
		const stream = source.acquire(device, scale, view);
		const ctx = canvas.getContext('2d');
		const linear = scale === 'linear';
		// Pip fractions are constant for this scale; recompute only when the effect re-runs.
		const pipList = pipPositions(PIP_FREQS, SPECTRUM_FMIN, SPECTRUM_FMAX, linear);

		// True right after a (re)size: the canvas is blank, so skip the spectrogram's self-scroll
		// (which would otherwise shift blank pixels in). Cleared after the first paint.
		let freshCanvas = true;
		let caps: number[] = [];
		let cappedAt = 0;
		let loudest = 0;
		let levelledAt = 0;

		const resolveColor = (): string => {
			if (cfg.current.color) return cfg.current.color;
			const accent = getComputedStyle(canvas).getPropertyValue('--np-accent').trim();
			return accent || FALLBACK_COLOR;
		};

		// Match the backing store to the displayed size × DPR so bars stay crisp on HiDPI.
		const fit = (): { w: number; h: number } => {
			const dpr = window.devicePixelRatio || 1;
			const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
			const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
			if (canvas.width !== w || canvas.height !== h) {
				canvas.width = w;
				canvas.height = h;
				freshCanvas = true; // resize wipes the canvas → rebuild the spectrogram from here
			}
			return { w, h };
		};

		// Vertical pips + labels for bars mode (frequency runs along x).
		const drawBarPips = (w: number, h: number): void => {
			if (!ctx || !cfg.current.pips || pipList.length === 0) return;
			const dpr = window.devicePixelRatio || 1;
			const t = Math.max(1, Math.round(dpr));
			ctx.textBaseline = 'bottom';
			ctx.font = `${Math.max(8, Math.round(9 * dpr))}px sans-serif`;
			for (const p of pipList) {
				const x = p.frac * w;
				ctx.fillStyle = PIP_LINE;
				ctx.fillRect(x, 0, t, h);
				ctx.fillStyle = PIP_TEXT;
				ctx.fillText(p.label, x + 2 * dpr, h - 2 * dpr);
			}
		};

		const drawBars = (frame: SpectrumFrame, w: number, h: number): void => {
			if (!ctx) return;
			ctx.clearRect(0, 0, w, h);
			const colorCss = resolveColor();
			// A faint baseline so an idle (silent) spectrum still reads as "a spectrum at rest" rather
			// than a blank, invisible box — and stays findable/selectable in the studio.
			const baseline = Math.max(1, Math.round(window.devicePixelRatio || 1));
			const middle = cfg.current.mode === 'mirror';
			ctx.fillStyle = colorCss;
			ctx.globalAlpha = 0.25;
			ctx.fillRect(0, middle ? (h - baseline) / 2 : h - baseline, w, baseline);
			ctx.globalAlpha = 1;
			const display = groupBands(frame.bands, Math.max(1, Math.round(cfg.current.bars)));
			ctx.fillStyle = colorCss;
			const shape = (bands: number[]) => {
				const list = spectrumBars(bands, w, h, cfg.current.gap);
				return cfg.current.mode === 'mirror' ? mirrored(list, h) : list;
			};
			for (const r of shape(display)) ctx.fillRect(r.x, r.y, r.w, r.h);
			if (cfg.current.peaks) {
				// Half the height in a second, however often frames come.
				caps = sinkCaps(caps, display, Math.min(1, (frame.ts_ms - cappedAt) / 2000));
				cappedAt = frame.ts_ms;
				const thick = baseline * 2;
				for (const r of shape(caps)) {
					if (r.h < 1) continue;
					ctx.fillRect(r.x, r.y - thick, r.w, thick);
					if (cfg.current.mode === 'mirror') ctx.fillRect(r.x, r.y + r.h, r.w, thick);
				}
			}
			drawBarPips(w, h); // gridlines + labels on top
		};

		const stroke = (w: number, h: number): number => {
			const thick = Math.max(1, 2 * (window.devicePixelRatio || 1));
			ctx?.clearRect(0, 0, w, h);
			if (ctx) {
				ctx.strokeStyle = resolveColor();
				ctx.lineWidth = thick;
				ctx.lineJoin = 'round';
				ctx.lineCap = 'round';
				ctx.beginPath();
			}
			return thick;
		};

		const drawLine = (frame: SpectrumFrame, w: number, h: number): void => {
			if (!ctx) return;
			const thick = stroke(w, h);
			const wave = cfg.current.mode === 'wave';
			const values = wave
				? (frame.wave ?? [])
				: groupBands(frame.bands, Math.max(2, Math.round(cfg.current.bars)));
			// Inside the canvas by half the line, so that it isn't cut off at the edges.
			const points = linePoints(values, w, h - thick, wave ? [-1, 1] : [0, 1]);
			for (const p of points) ctx.lineTo(p.x, p.y + thick / 2);
			ctx.stroke();
			if (!wave) {
				ctx.lineTo(w, h);
				ctx.lineTo(0, h);
				ctx.globalAlpha = 0.2;
				ctx.fillStyle = ctx.strokeStyle;
				ctx.fill();
				ctx.globalAlpha = 1;
				drawBarPips(w, h);
			}
		};

		const drawRing = (frame: SpectrumFrame, w: number, h: number): void => {
			if (!ctx) return;
			stroke(w, h);
			// Two spokes for each band.
			const display = groupBands(frame.bands, Math.max(1, Math.round(cfg.current.bars / 2)));
			const around = (Math.PI * 0.55 * Math.min(w, h)) / (display.length * 2);
			ctx.lineWidth = Math.max(1, around * (1 - cfg.current.gap));
			ctx.lineCap = 'butt';
			for (const s of ringSpokes(display, w, h)) {
				ctx.moveTo(s.x1, s.y1);
				ctx.lineTo(s.x2, s.y2);
			}
			ctx.stroke();
		};

		const drawSpectrogramColumn = (frame: SpectrumFrame, w: number, h: number): void => {
			if (!ctx) return;
			// Scroll the existing image one pixel left, then paint the newest frame as the right column
			// — but not on a fresh canvas (there's nothing to scroll, and reading it would shift blanks).
			if (!freshCanvas) ctx.drawImage(canvas, -1, 0);
			const n = frame.bands.length;
			if (n > 0) {
				const x = w - 1;
				for (let i = 0; i < n; i++) {
					// Low frequencies at the bottom, high at the top.
					const yTop = Math.round(h - ((i + 1) / n) * h);
					const yBottom = Math.round(h - (i / n) * h);
					const [r, g, b] = magnitudeColor(frame.bands[i]);
					ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
					ctx.fillRect(x, yTop, 1, Math.max(1, yBottom - yTop));
				}
			}
			// Horizontal pips (no labels — they'd smear under the scroll). A full-width line is invariant
			// to the 1px horizontal shift, so redrawing it each frame keeps it crisp.
			if (cfg.current.pips && pipList.length > 0) {
				const t = Math.max(1, Math.round(window.devicePixelRatio || 1));
				ctx.fillStyle = PIP_LINE;
				for (const p of pipList) ctx.fillRect(0, h - p.frac * h, w, t);
			}
		};

		const atLevel = (frame: SpectrumFrame): SpectrumFrame => {
			if (!cfg.current.autoLevel) return frame;
			const wave = frame.wave;
			const seconds = (frame.ts_ms - levelledAt) / 1000;
			loudest = wave
				? loudestWave(loudest, wave, seconds)
				: loudestOf(loudest, frame.bands, seconds);
			levelledAt = frame.ts_ms;
			return wave
				? { ...frame, wave: wave.map((v) => (v / loudest) * 0.9) }
				: { ...frame, bands: levelled(frame.bands, loudest) };
		};

		const render = (heard: SpectrumFrame): void => {
			if (!ctx) return;
			const frame = atLevel(heard);
			const { w, h } = fit();
			if (cfg.current.mode === 'spectrogram') drawSpectrogramColumn(frame, w, h);
			else if (cfg.current.mode === 'ring') drawRing(frame, w, h);
			else if (cfg.current.mode === 'line' || cfg.current.mode === 'wave') drawLine(frame, w, h);
			else drawBars(frame, w, h);
			freshCanvas = false;
		};

		// Push: paint on every frame the source delivers (immune to overlay rAF throttling).
		const offFrame = stream.onFrame(render);
		const initial = stream.latestFrame();
		if (initial) render(initial);
		// Repaint on resize (the canvas is wiped when its backing store changes; redraw the latest).
		const ro =
			typeof ResizeObserver !== 'undefined'
				? new ResizeObserver(() => {
						const f = stream.latestFrame();
						if (f) render(f);
					})
				: null;
		ro?.observe(canvas);

		return () => {
			offFrame();
			ro?.disconnect();
			stream.release();
		};
		// Re-subscribe when the source / device / scale changes; other config is read live (cfg).
	}, [source, device, scale, view]);

	return <canvas ref={canvasRef} className="np-spectrum" role="img" aria-label="audio spectrum" />;
}
