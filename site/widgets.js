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
const down = reading(35, 22), up = reading(14, 9);
const all = [cpu, gpu, ram, down, up];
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
const LENGTH = 228;
const opened = Date.now() - 72_000;
function show() {
	const now = new Date();
	$('time').textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
	$('date').textContent = now.toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' });
	const at = Math.floor((now - opened) / 1000) % LENGTH;
	$('at').textContent = `${Math.floor(at / 60)}:${String(at % 60).padStart(2, '0')}`;
	$('song').style.width = `${(at / LENGTH) * 100}%`;
	$('system').innerHTML = row('CPU', cpu) + row('GPU', gpu) + row('Memory', ram);
	$('net').innerHTML = speed('↓', down.now / 12, down) + speed('↑', up.now / 40, up);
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
