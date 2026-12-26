import {
	formatBytes,
	formatBytesPair,
	formatCompactRate,
	formatPercent,
	formatRate
} from './format';
import { t } from './i18n';
import { displays, LARGE_WIDTH, type Display, type Readings } from './vectorDisplay';
import {
	curve,
	flow,
	radar,
	RADAR_LABEL_WIDTH,
	scope,
	shortName,
	terrain,
	turbine
} from './vectorPlots';
import { Pen, type PixelMetrics, polar, tau } from './vectorStrokes';

function pair(used: number, total: number | undefined) {
	return total ? formatBytesPair(used, total) : formatBytes(used);
}
function bars(p: Pen, rows: number[][], x: number, y: number, w: number) {
	const pitch = w / rows.length;
	for (const [i, row] of rows.entries()) {
		const u = x + i * pitch;
		p.path([u, y, u, y - 49], 0.21);
		p.path([u, y, u, y - 0.49 * row.at(-1)!], 0.87, Math.min(4, pitch * 0.64));
	}
}
function footer(p: Pen, s: Readings) {
	if (!s.jobs.length) return;
	p.path([60, 687, 1140, 687], 0.24);
	p.label('CPU', 60, 748, 21);
	s.jobs.forEach((j, i) => {
		const x = 164 + 201 * i;
		p.label(shortName(j.name), x, 727, 17, 0.68, 'left', 180);
		p.label(formatPercent(j.pct, 1), x, 765, 23, 1);
	});
}

function emblem(p: Pen, display: Exclude<Display, 'radar'>) {
	if (display === 'scope') {
		const loop = [];
		for (let i = 0; i <= 48; i++) {
			const a = (tau * i) / 48;
			loop.push(78 + 22 * Math.sin(a), 56 + 14 * Math.sin(2 * a));
		}
		p.path(loop);
	} else if (display === 'terrain') {
		for (const y of [59, 65, 71]) p.path([57, y, 68, y - 16, 79, y - 5, 89, y - 21, 99, y]);
	} else {
		for (let i = 0; i < 8; i++) {
			const a = (tau * i) / 8;
			p.path([
				...polar(78, 55, 7, a),
				...polar(78, 55, 15, a + 0.36),
				...polar(78, 55, 20, a + 0.89)
			]);
		}
	}
}

// Layout coordinates are in a 1200 × 800 tube. Breakpoints use its actual width in CSS pixels.
export function face(display: Display, s: Readings, width: number, pixel?: PixelMetrics) {
	const p = new Pen(width / 1200, pixel),
		trace = new Pen(),
		alarm = new Pen();
	const large = width >= LARGE_WIDTH,
		tiny = width < 400;
	const x = tiny ? 344 : 600;
	const cpu = s.cpu != null ? formatPercent(s.cpu) : '';
	const gpu = s.gpu != null ? formatPercent(s.gpu) : '';
	const memory = s.ram != null ? formatBytes(s.ram, tiny ? 0 : 1) : '';
	const rate = large ? formatRate : formatCompactRate;
	const down = s.down != null ? '↓ ' + rate(s.down) : '';
	const up = s.up != null ? '↑ ' + rate(s.up) : '';
	const disk = [
		s.read != null ? 'R ' + formatRate(s.read) : '',
		s.write != null ? 'W ' + formatRate(s.write) : ''
	]
		.filter(Boolean)
		.join('  ');
	const video = s.vram != null ? 'VRAM ' + pair(s.vram, s.videoTotal) : '';
	const temp = s.temp != null ? Math.round(s.temp) + '°C' : '';
	const swap = s.swap != null ? t('Swap') + ' ' + pair(s.swap, s.swapTotal) : '';
	const title = displays.find((d) => d.display === display)!.label;
	function warning(v: number | undefined, u: number, y: number, w: number) {
		if (v != null && v >= 90) {
			alarm.path([u, y, u + w, y], 1, 3);
			alarm.path([u, y + 10, u + w, y + 10], 0.83, 2.5);
		}
	}
	function value(
		key: string,
		text: string,
		v: number | undefined,
		u: number,
		y: number,
		w: number,
		h: number
	) {
		if (!text) return;
		const caption = Math.max(h * 0.58, 10500 / width);
		p.label(key, u, y, caption);
		const gap = p.measure(key, caption) + 32;
		if (display === 'terrain') p.label(text, u + gap, y, h, 1, 'left', w - gap);
		else p.label(text, u + w, y, h, 1, 'right', w - gap);
		warning(v, u, y + 13, w);
	}
	function block(key: string, text: string, v: number | undefined, u: number, y: number) {
		if (!text) return;
		p.label(key, u, y, large ? 22 : 32);
		p.label(text, u, y + 76, large ? 54 : 51, 1, 'left', 202);
		warning(v, u, y + 90, 160);
	}
	if (large && display !== 'radar') {
		emblem(p, display);
		p.label(title, 117, 68, 23, 0.86, 'left', 256);
		p.label(s.clock, 1140, 68, 25, 0.85, 'right');
		p.path([58, 92, 1142, 92], 0.22);
		footer(p, s);
	}
	if (display === 'terrain') {
		terrain(p, trace, s, width);
		if (large) {
			const columns = [
				['CPU', cpu, s.cpu, 60, 180],
				['GPU', gpu, s.gpu, 252, 268],
				['RAM', s.ram != null ? pair(s.ram, s.total) : '', s.memory, 540, 296]
			] as const;
			for (const [key, text, pct, left, span] of columns) {
				if (!text) continue;
				p.label(key, left, 132, 21);
				p.label(text, left, 193, 40, 1, 'left', span);
				warning(pct, left, 205, Math.min(span, p.measure(text, 40)));
			}
			if (s.threads.length)
				p.label(t('{0} threads', s.threads.length), 60, 249, 17, 0.8, 'left', 172);
			p.label([video, temp].filter(Boolean).join(' '), 252, 249, 17, 0.8, 'left', 266);
			p.label(swap, 540, 249, 17, 0.7, 'left', 245);
			p.label(down, 1140, 150, 27, 1, 'right', 244);
			p.label(up, 1140, 202, 27, 1, 'right', 244);
			if (disk) p.label('C  ' + disk, 1140, 249, 17, 0.73, 'right', 332);
		} else {
			value('CPU', cpu, s.cpu, 55, 120, 291, 48);
			value('GPU', gpu, s.gpu, 394, 120, 291, 48);
			value('RAM', memory, s.memory, 737, 120, 400, 46);
			p.label(s.clock, 600, 218, 41, 0.63, 'center');
			p.label(down, 135, 736, 50, 1, 'left', 438);
			p.label(up, 650, 736, 50, 1, 'left', 438);
		}
	} else {
		if (display === 'scope') {
			scope(p, alarm, s, x);
			if (cpu || gpu) trace.path(curve(s.cpu, s.gpu), 1, 3.1);
		}
		if (display === 'turbine') {
			turbine(p, trace, alarm, s, x, large);
			if (cpu) {
				if (!tiny) p.label('CPU', x, 378, large ? 23 : 32, 0.82, 'center');
				p.label(cpu, x, tiny ? 423 : 435, tiny ? 48 : 41, 1, 'center', 149);
				warning(s.cpu, x - 49, 450, 98);
			}
		}
		const step = display === 'radar' ? radar(p, trace, s, width) : '';
		if (large && display === 'radar') {
			p.label(title, 781, 88, 19, 0.84, 'left', 209);
			p.label(s.clock, 1150, 88, 19, 0.8, 'right');
			for (const y of [117, 354, 503, 655]) p.path([781, y, 1150, y], 0.25);
			block('CPU', cpu, s.cpu, 781, 163);
			block('GPU', gpu, s.gpu, 978, 163);
			bars(p, s.threads, 781, 326, 155);
			p.label(video, 975, 296, 16, 0.8, 'left', 175);
			p.label(temp, 975, 330, 17);
			value('RAM', s.ram != null ? pair(s.ram, s.total) : '', s.memory, 781, 421, 367, 35);
			p.label(swap, 781, 477, 18, 0.72, 'left', 360);
			p.label(down, 781, 554, 27, 1, 'left', 360);
			p.label(up, 781, 596, 27, 1, 'left', 360);
			if (disk) p.label('C  ' + disk, 781, 634, 16, 0.76, 'left', 370);
			p.label(t('Bearing / CPU %'), 781, 699, 17, 0.7, 'left', 365);
			if (s.jobs.length) p.label(t('Range / {0} per ring', step), 781, 738, 17, 0.7, 'left', 365);
		} else if (tiny || display === 'radar') {
			const left = display === 'radar' ? 787 : 698,
				w = 1145 - left;
			p.label(s.clock, left + w / 2, 122, 46, 0.72, 'center');
			value('CPU', cpu, s.cpu, left, 245, w, 57);
			value('GPU', gpu, s.gpu, left, 364, w, 57);
			value('RAM', memory, s.memory, left, 479, w, 49);
			p.label(down, left, 598, 52, 1, 'left', w);
			p.label(up, left, 699, 52, 1, 'left', w);
			if (width >= RADAR_LABEL_WIDTH && s.jobs.length)
				p.label(t('{0}/ring', step), left, 750, 27, 0.8, 'left', w);
		} else {
			const isScope = display === 'scope';
			if (!large) p.label(s.clock, 600, 84, 35, 0.74, 'center');
			block(isScope ? 'CPU' : 'GPU', isScope ? cpu : gpu, isScope ? s.cpu : s.gpu, 57, 199);
			if (isScope) {
				bars(p, s.threads, 57, 377, 203);
				block('GPU', gpu, s.gpu, 927, 199);
			}
			if (large) {
				const u = isScope ? 927 : 57;
				p.label(video, u, 346, 17, 0.79, 'left', 212);
				p.label(temp, u, 386, 18);
				if (disk) p.label('C  ' + disk, 600, 66, 17, 0.73, 'center', 418);
				p.label(swap, 57, 644, 16, 0.7, 'left', 225);
			}
			block('RAM', memory, s.memory, 57, 475);
			if (large && s.total != null && memory) p.label('/ ' + formatBytes(s.total), 57, 602, 19);
			p.label(down, 927, isScope ? 502 : 225, large ? 30 : 38, 1, 'left', 225);
			p.label(up, 927, isScope ? 607 : 458, large ? 30 : 38, 1, 'left', 225);
			if (!isScope) {
				flow(p, s.rx, 927, 347, 207, 69);
				flow(p, s.tx, 927, 577, 207, 69);
			}
		}
	}
	return { p, trace, alarm, x };
}
