// Sample widgets: made-up readings that wander the way real ones do. Only the clock is real.
const $ = (id) => document.getElementById(id);
const less = matchMedia('(prefers-reduced-motion: reduce)');
let still = less.matches;

/** A reading that drifts around `home` and sometimes jumps. */
const reading = (home, swing) => ({ now: home, home, swing });
const step = (r) => {
	const jump = Math.random() < 0.08 ? (Math.random() - 0.3) * r.swing * 3 : 0;
	r.now += (r.home - r.now) * 0.15 + (Math.random() - 0.5) * r.swing + jump;
	r.now = Math.min(98, Math.max(2, r.now));
};
const cpu = reading(28, 14), gpu = reading(42, 12), ram = reading(54, 1.2);
const all = [cpu, gpu, ram];

const percent = (r) => `${Math.round(r.now)}%`;
const rows = [['CPU', cpu], ['GPU', gpu], ['Memory', ram]];
$('system').innerHTML = rows
	.map(([name]) => `<div class="row"><span>${name}</span><b></b><i class="bar"><i></i></i></div>`)
	.join('');
$('dials').innerHTML = [['CPU', cpu], ['GPU', gpu], ['RAM', ram]]
	.map(([name]) => `<div><svg viewBox="0 0 76 76">${'<circle cx="38" cy="38" r="35" pathLength="100"/>'.repeat(2)}</svg><b></b><span>${name}</span></div>`)
	.join('');
const net = reading(35, 26);
all.push(net);
const past = Array.from({ length: 34 }, () => (step(net), net.now));
// Text that is glitching: where its letters are, and how to put the text back.
const glitching = new Map();
/** Glitch the words, bars and pictures in an element, as the app's title does. With `change`, they go through it from
 * how they look now to how `change` makes them look, in a wave from top to bottom. */
function glitch(element, change) {
	if (still || glitching.has(element)) return change?.();
	const { top, height } = element.getBoundingClientRect();
	const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
	const texts = [];
	while (walker.nextNode()) if (walker.currentNode.data.trim()) texts.push(walker.currentNode);
	const places = texts.map((text) => {
		const range = document.createRange();
		range.selectNode(text);
		return { was: getComputedStyle(text.parentElement).fontFamily, down: (range.getBoundingClientRect().top - top) / height };
	});
	const undo = texts.map((text, i) => {
		const letters = [...text.data].map((letter) => {
			const l = document.createElement('x-l');
			l.textContent = l.dataset.l = letter;
			l.style.setProperty('--start', `${Math.round(change ? places[i].down * 420 + Math.random() * 180 : Math.random() * 380)}ms`);
			l.style.setProperty('--was', places[i].was);
			l.style.setProperty('--speed', `${Math.round(420 + Math.random() * 360)}ms`);
			return l;
		});
		text.replaceWith(...letters);
		return () => {
			letters[0].before(text);
			for (const l of letters) l.remove();
		};
	});
	element.classList.add('glitch');
	element.classList.toggle('swap', !!change);
	change?.();
	glitching.set(element, undo);
	setTimeout(() => {
		for (const back of undo) back();
		element.classList.remove('glitch', 'swap');
		glitching.delete(element);
	}, 1420);
}

const LENGTH = 228;
const opened = Date.now() - 72_000;
function show() {
	if (glitching.size) return; // it would replace the letters that are settling
	const now = new Date();
	$('time').textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
	$('date').textContent = now.toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' });
	const at = Math.floor((now - opened) / 1000) % LENGTH;
	$('at').textContent = `${Math.floor(at / 60)}:${String(at % 60).padStart(2, '0')}`;
	$('song').style.width = `${(at / LENGTH) * 100}%`;
	for (const [i, row] of [...$('system').children].entries()) {
		const value = percent(rows[i][1]);
		row.querySelector('b').textContent = value;
		row.querySelector('.bar i').style.width = value;
		const dial = $('dials').children[i];
		dial.querySelector('b').textContent = value;
		dial.style.setProperty('--v', rows[i][1].now);
	}
	past.push(net.now);
	past.shift();
	const line = `M${past.map((v, i) => `${((i / 33) * 272).toFixed(1)} ${(82 - v * 0.8).toFixed(1)}`).join('L')}`;
	$('line').setAttribute('d', line);
	$('area').setAttribute('d', `${line}V84H0Z`);
	$('rate').textContent = `${(net.now / 7).toFixed(1)} MB/s`;
}
show();
setInterval(() => {
	if (document.hidden) return;
	all.forEach(step);
	show();
}, 1000);

// The looks swap by themselves until someone picks one.
const side = document.querySelector('.side');
const looks = [...document.querySelectorAll('[data-look]:is(button)')];
const wear = (look) => {
	if (look === document.body.dataset.look) return;
	for (const button of looks) button.setAttribute('aria-pressed', button.dataset.look === look);
	slide();
	glitch(side, () => {
		document.body.dataset.look = look;
		scope();
	});
};
/** A film plays by itself while it is seen, unless someone paused it. */
for (const film of window.IntersectionObserver ? document.querySelectorAll('video') : []) {
	let inView = false, ours = false, byHand = false;
	const stop = () => {
		if (film.paused) return;
		ours = true;
		film.pause();
	};
	const update = () => {
		if (!inView || document.hidden) stop();
		else if (!less.matches && !byHand) film.play().catch(() => undefined);
	};
	film.addEventListener('pause', () => {
		if (!ours) byHand = true;
		ours = false;
	});
	film.addEventListener('play', () => (byHand = false));
	new IntersectionObserver((entries) => {
		inView = entries.at(-1).isIntersecting;
		update();
	}, { threshold: 0.3 }).observe(film);
	document.addEventListener('visibilitychange', update);
	less.addEventListener('change', () => (less.matches ? stop() : update()));
}
/** The scope's beam: CPU pulls it sideways, GPU up and down. */
let beam = 0;
const trace = (now) => {
	const a = 40 + cpu.now * 0.7, b = 40 + gpu.now * 0.6;
	const points = Array.from({ length: 121 }, (_, i) => {
		const t = (i / 120) * Math.PI * 2;
		return `${(a * Math.sin(3 * t + now / 1900)).toFixed(1)} ${(b * Math.sin(2 * t)).toFixed(1)}`;
	});
	$('beam').setAttribute('d', `M${points.join('L')}Z`);
	beam = seen && !still && document.body.dataset.look === 'vectorscope' ? requestAnimationFrame(trace) : 0;
};
/** Run the scope only while it is seen. */
let seen = true;
const scope = () => {
	if (document.body.dataset.look === 'vectorscope') beam ||= requestAnimationFrame(trace);
};
if (window.IntersectionObserver)
	new IntersectionObserver((entries) => {
		seen = entries.at(-1).isIntersecting;
		scope();
	}).observe(side);
less.addEventListener('change', () => {
	still = less.matches;
	scope();
	if (still) timer?.cancel();
	else if (!picked) count();
});
/** Move the highlight to the look being worn. */
const slide = () => {
	const [bar, on] = [document.querySelector('.looks'), document.querySelector('.looks [aria-pressed=true]')];
	const places = { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight };
	for (const [name, px] of Object.entries(places)) bar.style.setProperty(`--${name}`, `${px}px`);
	bar.classList.add('slides');
};
addEventListener('resize', slide);
// The highlight fills up, and then it is the next look's turn. Picking one stops that.
let timer, picked;
const count = () => {
	if (still) return;
	const fill = ['inset(0 100% 0 0 round 6px)', 'inset(0 0 0 0 round 6px)'];
	timer = document.querySelector('.looks').animate({ clipPath: fill }, { duration: 8000, pseudoElement: '::after' });
	timer.onfinish = () => {
		const now = looks.findIndex((button) => button.dataset.look === document.body.dataset.look);
		wear(looks[(now + 1) % looks.length].dataset.look);
		count();
	};
};
/** Wait while a widget is held or the page is hidden. */
const wait = () => {
	if (timer?.playState === 'idle') return;
	if (document.hidden || document.querySelector('.held')) timer?.pause();
	else timer?.play();
};
document.addEventListener('visibilitychange', wait);
for (const button of looks)
	button.addEventListener('click', () => {
		picked = true;
		timer?.cancel();
		wear(button.dataset.look);
	});

const title = document.querySelector('h1');
title.addEventListener('pointerenter', () => glitch(title));
document.fonts.ready.then(() => {
	slide();
	if (!picked) count();
	glitch(title);
	glitch(side);
});

// The sky and the widgets shift a little with the mouse, which gives them depth.
if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
	const [now, to] = [[0, 0], [0, 0]];
	let frame = 0;
	const follow = () => {
		for (const i of [0, 1]) now[i] += (to[i] - now[i]) * 0.07;
		const there = Math.hypot(to[0] - now[0], to[1] - now[1]) < 0.002;
		document.body.style.setProperty('--mx', now[0].toFixed(4));
		document.body.style.setProperty('--my', now[1].toFixed(4));
		frame = there ? 0 : requestAnimationFrame(follow);
	};
	addEventListener('pointermove', (e) => {
		if (still) return;
		to[0] = (e.clientX / innerWidth) * 2 - 1;
		to[1] = (e.clientY / innerHeight) * 2 - 1;
		frame ||= requestAnimationFrame(follow);
	});
	less.addEventListener('change', () => {
		if (!less.matches) return;
		cancelAnimationFrame(frame);
		frame = 0;
		for (const i of [0, 1]) now[i] = to[i] = 0;
		for (const name of ['--mx', '--my']) document.body.style.removeProperty(name);
	});
}

// The marks near the mouse light up, as on Studio's grid.
const marks = document.querySelector('.sky b');
addEventListener('pointermove', (e) => {
	if (e.pointerType === 'touch') return;
	marks.style.setProperty('--px', `${e.clientX}px`);
	marks.style.setProperty('--py', `${e.clientY}px`);
	marks.classList.add('on');
});
document.documentElement.addEventListener('pointerleave', () => marks.classList.remove('on'));

// Drag a widget with a mouse or pen; a finger scrolls the page. It leans as it moves, and flies on when let go.
for (const widget of document.querySelectorAll('.w')) {
	let [x, y] = [0, 0];
	widget.addEventListener('dragstart', (e) => e.preventDefault());
	widget.addEventListener('pointerdown', (e) => {
		if (e.pointerType === 'touch' || e.button !== 0) return;
		const [fromX, fromY] = [e.clientX - x, e.clientY - y];
		const home = widget.getBoundingClientRect();
		const [homeX, homeY] = [home.left - x, home.top - y];
		let [vx, vy, lastX, lastY, frame] = [0, 0, x, y, 0];
		const put = () => (widget.style.translate = `${x}px ${y}px`);
		const lean = () => {
			vx += (x - lastX - vx) * 0.25;
			vy += (y - lastY - vy) * 0.25;
			[lastX, lastY] = [x, y];
			if (!still) widget.style.rotate = `${Math.max(-9, Math.min(9, vx * 0.45))}deg`;
			frame = requestAnimationFrame(lean);
		};
		widget.setPointerCapture(e.pointerId);
		widget.classList.add('held');
		wait();
		const move = (to) => {
			[x, y] = [to.clientX - fromX, to.clientY - fromY];
			put();
		};
		widget.addEventListener('pointermove', move);
		widget.addEventListener('lostpointercapture', () => {
			widget.removeEventListener('pointermove', move);
			cancelAnimationFrame(frame);
			widget.classList.remove('held');
			wait();
			widget.style.rotate = '';
			if (!still) [x, y] = [x + vx * 7, y + vy * 7];
			// Not off the page.
			x = Math.max(16 - homeX, Math.min(innerWidth - home.width - 16 - homeX, x));
			y = Math.max(16 - homeY, Math.min(innerHeight - home.height - 16 - homeY, y));
			put();
		}, { once: true });
		lean();
	});
}
