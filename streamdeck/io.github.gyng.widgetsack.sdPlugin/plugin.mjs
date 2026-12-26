// The Stream Deck app starts this and talks to it over a WebSocket; widgetsack is asked over HTTP
// (widgetsack/src/streamdeck.rs). No packages: Node 24 has both. What to show and ask is in deck.mjs.
import { readFile } from 'node:fs/promises';
import { homedir, platform } from 'node:os';
import { join } from 'node:path';
import { kindOf, look, press, turn } from './deck.mjs';

const LOOK_MS = 1000;
/** After a change, what widgetsack says may still be the old value. */
const SETTLE_MS = 1500;
/** A monitor is slow to ask, and seldom changes by itself. */
const BRIGHTNESS_MS = 60_000;
/** A dial that is turning asks for many places in a track; players want one. */
const SEEK_WAIT_MS = 250;

const folder =
	platform() === 'win32'
		? (process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'))
		: join(homedir(), 'Library', 'Application Support');
const ADDRESS = process.env.WIDGETSACK_STREAMDECK ?? join(folder, 'io.github.gyng', 'streamdeck.json');

const args = new Map();
for (let i = 2; i + 1 < process.argv.length; i += 2) args.set(process.argv[i], process.argv[i + 1]);
const socket = new WebSocket(`ws://127.0.0.1:${args.get('-port')}`);
const send = (message) => socket.send(JSON.stringify(message));

/** The keys and dials on screen, by context. */
const shown = new Map();
/** What widgetsack said last; null while it can't be reached. */
let state = null;
/** Monitor → its brightness, null when it has none to change, and when it was asked. */
const brightness = new Map();
/** Where widgetsack listens. Read again after it could not be reached: both change when it restarts. */
let address = null;

async function ask(method, path, body) {
	const known = address;
	address ??= JSON.parse(await readFile(ADDRESS, 'utf8'));
	let answer;
	try {
		answer = await fetch(address.url + path, {
			method,
			headers: { authorization: `Bearer ${address.token}`, 'content-type': 'application/json' },
			...(body ? { body: JSON.stringify(body) } : {}),
			signal: AbortSignal.timeout(8000)
		});
	} catch (error) {
		address = null;
		// Only a question may be asked twice: a change could have been made although the answer got lost.
		if (known && method === 'GET') return ask(method, path);
		throw error;
	}
	if (answer.status === 401) {
		address = null;
		// Refused, so nothing was done.
		if (known) return ask(method, path, body);
	}
	const said = await answer.json();
	if (!answer.ok) throw new Error(said.error);
	return said;
}

const monitorOf = (key) => key.settings.monitor ?? '';
const levelOf = (key) => brightness.get(monitorOf(key))?.level ?? null;

function draw(context, key) {
	const { feedback, state: number, title, image } = look(key, state, levelOf(key));
	const put = (event, payload) => {
		const text = JSON.stringify(payload);
		// Sent only when it is something else than what is there.
		if (key.drawn[event] === text) return;
		key.drawn[event] = text;
		send({ event, context, payload });
	};
	if (feedback) return put('setFeedback', feedback);
	put('setState', { state: number });
	put('setTitle', { title });
	if (image) put('setImage', { image });
}
const drawAll = () => shown.forEach((key, context) => draw(context, key));

let changed = -Infinity;
let looking = false;
async function lookNow() {
	if (looking || !shown.size) return;
	looking = true;
	const asked = performance.now();
	try {
		const said = await ask('GET', '/state');
		// What the user does meanwhile counts more.
		if (!pending.size && asked - changed > SETTLE_MS) state = said;
	} catch {
		state = null;
	}
	looking = false;
	drawAll();
	if (state) void readBrightness();
}
setInterval(() => void lookNow(), LOOK_MS);

async function readBrightness() {
	for (const key of [...shown.values()]) {
		const monitor = monitorOf(key);
		const known = brightness.get(monitor);
		if (key.kind !== 'brightness' || !key.dial) continue;
		if (known && performance.now() - known.at < BRIGHTNESS_MS) continue;
		brightness.set(monitor, { level: known?.level ?? null, at: performance.now() });
		const asked = performance.now();
		const said = await ask('POST', '/brightness', { monitor }).catch(() => null);
		const now = brightness.get(monitor);
		if (now.at <= asked) brightness.set(monitor, { level: said?.level ?? null, at: asked });
		drawAll();
	}
}

/** Changes on their way, by what they change: one at a time, and only the latest waits. */
const pending = new Map();
async function change(context, request) {
	const target = request.path + (request.body.monitor ?? '');
	const waiting = pending.get(target);
	if (waiting) {
		waiting.next = { context, request };
		return;
	}
	const line = { next: { context, request } };
	pending.set(target, line);
	while (line.next) {
		if (request.body.action === 'seek') await new Promise((go) => setTimeout(go, SEEK_WAIT_MS));
		const now = line.next;
		line.next = null;
		await act(now.context, now.request);
	}
	pending.delete(target);
}

/** Never asked twice: it may have worked although the answer got lost. */
async function act(context, { path, body }) {
	try {
		await ask('POST', path, body);
	} catch (error) {
		send({ event: 'showAlert', context });
		send({ event: 'logMessage', payload: { message: `${path}: ${error.message}` } });
	}
	changed = performance.now();
}

async function pressed(context, key) {
	const request = press(key, state);
	if (!request) return send({ event: 'showAlert', context });
	if (request.path === '/brightness')
		brightness.set(monitorOf(key), { level: request.body.level, at: performance.now() });
	await act(context, request);
	// Shown as soon as it is known, instead of at the next look.
	changed = -Infinity;
	await lookNow();
}

function turned(context, key, ticks) {
	const request = turn(key, ticks, state, levelOf(key));
	if (!request) return;
	state = request.state;
	if (request.level !== undefined)
		brightness.set(monitorOf(key), { level: request.level, at: performance.now() });
	drawAll();
	void change(context, request);
}

const events = {
	willAppear({ action, context, payload }) {
		const dial = payload.controller === 'Encoder';
		shown.set(context, { kind: kindOf(action), dial, settings: payload.settings, drawn: {} });
		draw(context, shown.get(context));
		void lookNow();
	},
	willDisappear: ({ context }) => void shown.delete(context),
	didReceiveSettings({ context, payload }) {
		const key = shown.get(context);
		if (!key) return;
		key.settings = payload.settings;
		draw(context, key);
		void lookNow();
	},
	keyDown: ({ context }) => void pressed(context, shown.get(context)),
	dialDown: ({ context }) => void pressed(context, shown.get(context)),
	touchTap({ context }) {
		const key = shown.get(context);
		void pressed(context, key.kind === 'play' ? { ...key, kind: 'next' } : key);
	},
	dialRotate: ({ context, payload }) => turned(context, shown.get(context), payload.ticks),
	systemDidWakeUp() {
		brightness.clear();
		void lookNow();
	},
	/** The settings of a key or dial are open and ask what there is to choose. */
	async sendToPlugin({ action, context }) {
		const [now, monitors] = await Promise.all([
			ask('GET', '/state').catch(() => null),
			ask('GET', '/monitors').catch(() => [])
		]);
		const payload = { connected: !!now, layouts: now?.layouts ?? [], monitors };
		send({ event: 'sendToPropertyInspector', action, context, payload });
	}
};

socket.onopen = () => send({ event: args.get('-registerEvent'), uuid: args.get('-pluginUUID') });
socket.onmessage = ({ data }) => {
	const message = JSON.parse(data);
	const known = Object.hasOwn(events, message.event);
	// A key can be gone by the time its event is read.
	const needsKey = ['keyDown', 'dialDown', 'touchTap', 'dialRotate'].includes(message.event);
	if (known && (!needsKey || shown.has(message.context))) void events[message.event](message);
};
// The Stream Deck app is gone.
socket.onclose = () => process.exit(0);
