// Runs the plugin as the Stream Deck app does, against a stand-in for that app and for widgetsack.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { clock, kindOf, look, press, turn } from './io.github.gyng.widgetsack.sdPlugin/deck.mjs';
import { files, pack } from './pack.mjs';

const ID = 'io.github.gyng.widgetsack.';
const folder = new URL('./io.github.gyng.widgetsack.sdPlugin/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', folder), 'utf8'));

const STATE = {
	playing: {
		source: 'spotify',
		title: 'Song',
		artist: 'Band',
		playing: true,
		position: 65,
		duration: 130
	},
	volume: { level: 40, muted: false },
	layouts: [{ id: 'work', name: 'Work', on: true }],
	awake: { active: false, screen: false, until_ms: null }
};
const key = (kind, settings = {}, dial = false) => ({ kind, settings, dial });

test('the manifest names files that exist, and actions the plugin knows', () => {
	const image = (path) => ['.svg', '.png'].some((end) => existsSync(new URL(path + end, folder)));
	assert.ok(image(manifest.Icon) && image(manifest.CategoryIcon));
	for (const action of manifest.Actions) {
		assert.ok(image(action.Icon), action.Icon);
		for (const { Image } of action.States) assert.ok(image(Image), Image);
		if (action.Encoder) assert.ok(image(action.Encoder.Icon));
		assert.ok(press(key(kindOf(action.UUID), { layout: 'work' }), STATE), action.UUID);
	}
	for (const path of [manifest.CodePath, manifest.PropertyInspectorPath])
		assert.ok(existsSync(new URL(path, folder)));
});

test('keys show how things are', () => {
	assert.equal(look(key('play'), STATE).state, 1);
	assert.deepEqual(look(key('volume'), STATE), {
		state: 0,
		title: '40%',
		image: 'images/key-volume.svg'
	});
	assert.equal(look(key('volume'), { ...STATE, volume: { level: 40, muted: true } }).title, 'Muted');
	assert.equal(look(key('volume'), { ...STATE, volume: null }).title, 'No sound');
	assert.equal(look(key('volume', { does: 'up' }), STATE).image, 'images/key-volume-up.svg');
	assert.deepEqual(look(key('layout', { layout: 'work' }), STATE), { state: 1, title: 'Work' });
	assert.equal(look(key('layout', { layout: 'gone' }), STATE).title, 'Choose one');
	assert.equal(look(key('brightness', { level: '' }), STATE).title, '50%');
	assert.equal(look(key('awake'), STATE).state, 0);
	assert.equal(look(key('volume'), null).title, 'Off');
});

test('dials show how things are', () => {
	const dial = (kind, state, level) => look(key(kind, {}, true), state, level).feedback;
	assert.deepEqual(dial('play', STATE), {
		title: 'Song',
		icon: 'images/dial-pause.svg',
		value: '1:05',
		indicator: { value: 50 }
	});
	assert.equal(dial('play', { ...STATE, playing: null }).title, 'Nothing plays');
	assert.equal(dial('volume', STATE).value, '40%');
	assert.equal(dial('brightness', STATE).value, '–');
	assert.equal(dial('brightness', STATE, 70).indicator.value, 70);
	for (const kind of ['play', 'volume', 'brightness'])
		assert.equal(dial(kind, null).title, 'widgetsack is off');
	assert.equal(clock(3725.9), '1:02:05');
});

test('a dial stays within its range, and does nothing without something to turn', () => {
	assert.equal(turn(key('volume'), 100, STATE).body.level, 100);
	assert.equal(turn(key('volume', { step: '10' }), -2, STATE).body.level, 20);
	assert.equal(turn(key('play', { step: 30 }), 9, STATE).body.value, 130);
	assert.equal(turn(key('brightness', { monitor: 'LEFT' }), 5, STATE, 50).body.level, 60);
	assert.equal(turn(key('brightness'), 5, STATE, null), null);
	assert.equal(turn(key('play'), 1, { ...STATE, playing: null }), null);
	assert.equal(turn(key('volume'), 1, null), null);
});

test('it packs into the same installer each time, with the version of the app', async () => {
	assert.deepEqual(pack('1.2.3'), pack('1.2.3'));
	const packed = files('1.2.3').find(({ name }) => name.endsWith('manifest.json'));
	assert.equal(JSON.parse(packed.data).Version, '1.2.3.0');
	assert.equal(packed.name, 'io.github.gyng.widgetsack.sdPlugin/manifest.json');
});

// ---- the running plugin ----

/** One text message from a client's frame, which is always masked. */
function unframe(data) {
	const messages = [];
	while (data.length > 6) {
		let length = data[1] & 127;
		let at = 2;
		if (length === 126) {
			length = data.readUInt16BE(2);
			at = 4;
		}
		if (data.length < at + 4 + length) break;
		const mask = data.subarray(at, at + 4);
		const body = Buffer.from(data.subarray(at + 4, at + 4 + length));
		for (let i = 0; i < body.length; i++) body[i] ^= mask[i % 4];
		if ((data[0] & 15) === 1) messages.push(JSON.parse(body.toString()));
		data = data.subarray(at + 4 + length);
	}
	return { messages, rest: data };
}
function frame(message) {
	const body = Buffer.from(JSON.stringify(message));
	const head = body.length < 126 ? [129, body.length] : [129, 126, body.length >> 8, body.length & 255];
	return Buffer.concat([Buffer.from(head), body]);
}

const place = mkdtempSync(join(tmpdir(), 'widgetsack-deck-'));
const descriptor = join(place, 'streamdeck.json');
const heard = [];
const asked = [];
let answers;
let deck;
let plugin;

const listen = (server) =>
	new Promise((ready) => server.listen(0, '127.0.0.1', () => ready(server.address().port)));
const until = async (what, test, ms = 6000) => {
	const end = Date.now() + ms;
	for (;;) {
		const found = test();
		if (found) return found;
		assert.ok(Date.now() < end, `never happened: ${what}\n${JSON.stringify(heard)}`);
		await new Promise((go) => setTimeout(go, 20));
	}
};
const tell = (message) => deck.write(frame(message));
const appear = (context, kind, { controller = 'Keypad', settings = {} } = {}) =>
	tell({ event: 'willAppear', action: ID + kind, context, payload: { controller, settings } });
const last = (event, context) =>
	heard.findLast((said) => said.event === event && said.context === context)?.payload;
const posts = (path) => asked.filter((request) => request.path === path);

const app = createServer((request, response) => {
	let text = '';
	request.on('data', (part) => (text += part));
	request.on('end', () => {
		if (request.headers.authorization !== `Bearer ${answers.token}`) {
			response.writeHead(401).end('{"error":"unauthorized"}');
			return;
		}
		const body = text ? JSON.parse(text) : undefined;
		if (request.method === 'POST') asked.push({ path: request.url, body });
		const answer = answers[request.url] ?? {};
		response.writeHead(answer.error ? 502 : 200).end(JSON.stringify(answer));
	});
});
const streamDeck = createServer().on('upgrade', (request, socket) => {
	const accept = createHash('sha1')
		.update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
		.digest('base64');
	socket.write(
		`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`
	);
	deck = socket;
	let rest = Buffer.alloc(0);
	socket.on('error', () => {});
	socket.on('data', (data) => {
		const read = unframe(Buffer.concat([rest, data]));
		rest = read.rest;
		heard.push(...read.messages);
	});
});
const publish = (port, token) =>
	writeFileSync(descriptor, JSON.stringify({ url: `http://127.0.0.1:${port}`, token }));
let appPort;

before(async () => {
	appPort = await listen(app);
	const port = await listen(streamDeck);
	plugin = spawn(
		process.execPath,
		[new URL('plugin.mjs', folder), '-port', port, '-pluginUUID', 'PLUGIN', '-registerEvent', 'registerPlugin', '-info', '{}'].map(
			(arg) => (arg instanceof URL ? decodeURIComponent(arg.pathname).replace(/^\/(\w:)/, '$1') : String(arg))
		),
		{ env: { ...process.env, WIDGETSACK_STREAMDECK: descriptor }, stdio: 'inherit' }
	);
	await until('it registers', () => heard.length);
	assert.deepEqual(heard[0], { event: 'registerPlugin', uuid: 'PLUGIN' });
});
beforeEach(() => {
	answers = {
		token: 'one',
		'/state': structuredClone(STATE),
		'/brightness': { level: 70 },
		'/monitors': [{ id: 'LEFT', name: 'Left' }]
	};
	publish(appPort, 'one');
	asked.length = 0;
});
after(() => {
	deck?.destroy();
	plugin?.kill();
	app.close();
	streamDeck.close();
	rmSync(place, { recursive: true });
});

test('a key is drawn, does its thing once and shows the outcome', async () => {
	appear('mute', 'volume');
	await until('its volume', () => last('setTitle', 'mute')?.title === '40%');
	answers['/state'].volume.muted = true;
	tell({ event: 'keyDown', context: 'mute', payload: {} });
	await until('muted', () => last('setTitle', 'mute')?.title === 'Muted');
	assert.deepEqual(posts('/volume'), [{ path: '/volume', body: { mute: 'toggle' } }]);
	tell({ event: 'willDisappear', context: 'mute' });
});

test('a turned dial shows the new value at once and sends the last one', async () => {
	appear('seek', 'play', { controller: 'Encoder' });
	await until('the song', () => last('setFeedback', 'seek')?.title === 'Song');
	for (let i = 0; i < 6; i++) tell({ event: 'dialRotate', context: 'seek', payload: { ticks: 1 } });
	await until('its place', () => last('setFeedback', 'seek')?.value === '1:35');
	await until('a seek', () => posts('/media').length);
	assert.deepEqual(posts('/media'), [
		{ path: '/media', body: { action: 'seek', source: 'spotify', value: 95 } }
	]);
	tell({ event: 'touchTap', context: 'seek', payload: {} });
	await until('the next track', () => posts('/media').at(-1).body.action === 'next');
	tell({ event: 'willDisappear', context: 'seek' });
});

test('a monitor says its brightness, and is told the new one', async () => {
	appear('dim', 'brightness', { controller: 'Encoder', settings: { monitor: 'LEFT' } });
	await until('its brightness', () => last('setFeedback', 'dim')?.value === '70%');
	tell({ event: 'dialRotate', context: 'dim', payload: { ticks: -5 } });
	await until('a change', () => posts('/brightness').length > 1);
	assert.deepEqual(posts('/brightness').at(-1).body, { monitor: 'LEFT', level: 60 });
	assert.equal(last('setFeedback', 'dim').value, '60%');
	tell({ event: 'willDisappear', context: 'dim' });
});

test('what fails is shown, and never tried again', async () => {
	appear('layout', 'layout', { settings: { layout: 'work' } });
	await until('its name', () => last('setTitle', 'layout')?.title === 'Work');
	answers['/layout'] = { error: 'There is no such layout' };
	tell({ event: 'keyDown', context: 'layout', payload: {} });
	await until('an alert', () => heard.some((m) => m.event === 'showAlert' && m.context === 'layout'));
	assert.equal(posts('/layout').length, 1);
	tell({ event: 'willDisappear', context: 'layout' });
});

test('it finds widgetsack again after a restart', async () => {
	appear('again', 'volume');
	await until('its volume', () => last('setTitle', 'again')?.title === '40%');
	rmSync(descriptor);
	answers.token = 'two';
	await until('that it is off', () => last('setTitle', 'again')?.title === 'Off');
	publish(appPort, 'two');
	await until('its volume', () => last('setTitle', 'again')?.title === '40%');
	tell({ event: 'willDisappear', context: 'again' });
});

test('the settings of a key hear what there is to choose', async () => {
	tell({ event: 'sendToPlugin', action: `${ID}layout`, context: 'layout', payload: {} });
	const said = await until('an answer', () => last('sendToPropertyInspector', 'layout'));
	assert.deepEqual(said, {
		connected: true,
		layouts: STATE.layouts,
		monitors: [{ id: 'LEFT', name: 'Left' }]
	});
});
