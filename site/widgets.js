// Sample widgets: made-up readings that wander the way real ones do. Only the clock is real.
const $ = (id) => document.getElementById(id);
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A reading that drifts around `home` and sometimes jumps. */
const reading = (home, swing) => ({ now: home, home, swing, past: [] });
const step = (r) => {
	const jump = Math.random() < 0.08 ? (Math.random() - 0.3) * r.swing * 3 : 0;
	r.now += (r.home - r.now) * 0.15 + (Math.random() - 0.5) * r.swing + jump;
	r.now = Math.min(98, Math.max(2, r.now));
	r.past.push(r.now);
	if (r.past.length > 40) r.past.shift();
};
const cpu = reading(28, 14), gpu = reading(42, 12), ram = reading(54, 1.2);
const disk = reading(61, 0.2), vram = reading(37, 3), battery = reading(82, 0.3);
const down = reading(35, 22), up = reading(14, 9);
const cores = Array.from({ length: 8 }, (_, i) => reading(18 + ((i * 17) % 40), 22));
const all = [cpu, gpu, ram, disk, vram, battery, down, up, ...cores];
for (let i = 0; i < 40; i++) all.forEach(step);

const line = (r, w, h) => {
	const points = r.past.map((v, i) => `${((i / 39) * w).toFixed(1)},${(h - (v / 100) * h).toFixed(1)}`);
	return `<svg width="${w}" height="${h}"><polyline points="${points.join(' ')}"/></svg>`;
};
const percent = (r) => `${Math.round(r.now)}%`;
const row = (name, r) =>
	`<div class="row"><span>${name}</span><b>${percent(r)}</b><i class="bar"><i style="width:${percent(r)}"></i></i></div>`;
const speed = (arrow, mb, r) =>
	`<div class="row"><b>${arrow} ${mb < 1 ? `${Math.round(mb * 1000)} KB/s` : `${mb.toFixed(1)} MB/s`}</b>${line(r, 180, 22)}</div>`;
const dial = (name, r) => {
	const arc = (share) => `<circle cx="42" cy="42" r="38" pathLength="100" stroke-dasharray="${75 * share} 100" transform="rotate(135 42 42)"`;
	return `<div class="dial"><svg viewBox="0 0 84 84">${arc(1)} style="stroke:var(--track)"/>${arc(r.now / 100)}/></svg><b>${Math.round(r.now)}</b><span>${name}</span></div>`;
};

const LENGTH = 228;
const opened = Date.now() - 72_000;
function show() {
	const now = new Date();
	$('time').textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
	$('date').textContent = now.toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' });
	const at = Math.floor((now - opened) / 1000) % LENGTH;
	$('at').textContent = `${Math.floor(at / 60)}:${String(at % 60).padStart(2, '0')}`;
	$('song').style.width = `${(at / LENGTH) * 100}%`;
	$('system').innerHTML = row('Disk C:', disk) + row('GPU memory', vram) + row('Battery', battery);
	$('net').innerHTML = speed('↓', down.now / 12, down) + speed('↑', up.now / 40, up);
	$('dials').innerHTML = dial('CPU', cpu) + dial('GPU', gpu) + dial('RAM', ram);
	$('cores').innerHTML = `<span>CPU cores</span><div>${cores.map((core) => line(core, 56, 18)).join('')}</div>`;
}
show();
setInterval(() => {
	if (document.hidden) return;
	all.forEach(step);
	show();
}, 1000);

// The looks swap by themselves until someone picks one. Auto starts them again.
const looks = [...document.querySelectorAll('[data-look]:is(button)')];
let timer;
const wear = (look) => {
	document.body.dataset.look = look;
	for (const button of looks) button.setAttribute('aria-pressed', button.dataset.look === look);
};
const auto = (on) => {
	clearInterval(timer);
	$('auto').setAttribute('aria-pressed', on);
	if (!on) return;
	timer = setInterval(() => {
		if (document.hidden || document.querySelector('.held')) return;
		const now = looks.findIndex((button) => button.dataset.look === document.body.dataset.look);
		wear(looks[(now + 1) % looks.length].dataset.look);
	}, 5000);
};
for (const button of looks)
	button.addEventListener('click', () => {
		auto(false);
		wear(button.dataset.look);
	});
$('auto').addEventListener('click', () => auto($('auto').getAttribute('aria-pressed') !== 'true'));
auto(!still);

// Drag a widget with a mouse or pen; a finger scrolls the page.
for (const widget of document.querySelectorAll('.w')) {
	let [x, y] = [0, 0];
	widget.addEventListener('dragstart', (e) => e.preventDefault());
	widget.addEventListener('pointerdown', (e) => {
		if (e.pointerType === 'touch' || e.button !== 0) return;
		const [fromX, fromY] = [e.clientX - x, e.clientY - y];
		widget.setPointerCapture(e.pointerId);
		widget.classList.add('held');
		const move = (to) => {
			[x, y] = [to.clientX - fromX, to.clientY - fromY];
			widget.style.translate = `${x}px ${y}px`;
		};
		widget.addEventListener('pointermove', move);
		widget.addEventListener('lostpointercapture', () => {
			widget.removeEventListener('pointermove', move);
			widget.classList.remove('held');
		}, { once: true });
	});
}

// The Fireflies theme from the showcase, in miniature. A busier CPU wakes more of them.
const canvas = $('fireflies');
const flies = Array.from({ length: 46 }, () => Array.from({ length: 5 }, Math.random));
function draw(ms) {
	const t = ms / 1000, scale = Math.min(2, devicePixelRatio), w = innerWidth, h = innerHeight;
	if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
		canvas.width = Math.round(w * scale);
		canvas.height = Math.round(h * scale);
	}
	const c = canvas.getContext('2d');
	c.setTransform(scale, 0, 0, scale, 0, 0);
	c.clearRect(0, 0, w, h);
	const awake = 0.35 + cpu.now / 130;
	for (const [a, b, p, q, order] of flies) {
		if (order > awake) continue;
		const x = a * w + Math.sin(t * 0.11 + p * 60) * 40, y = h * (0.62 + b * 0.36) + Math.sin(t * 0.083 + q * 60) * 24;
		c.globalAlpha = (0.5 + 0.5 * Math.sin(t * (0.4 + 0.3 * q) + p * 30)) ** 3;
		const glow = c.createRadialGradient(x, y, 0, x, y, 8);
		glow.addColorStop(0, '#fff8b8');
		glow.addColorStop(0.16, '#dcec6a70');
		glow.addColorStop(1, '#b8d84000');
		c.fillStyle = glow;
		c.fillRect(x - 8, y - 8, 16, 16);
	}
}
if (still) draw(9000);
else {
	let last = 0;
	const loop = (ms) => {
		if (ms - last > 48) draw((last = ms));
		requestAnimationFrame(loop);
	};
	requestAnimationFrame(loop);
}
