// What each key and dial shows, and what it asks widgetsack for. Pure: plugin.mjs does the talking.

const PREFIX = 'io.github.gyng.widgetsack.';
/** `play` for `io.github.gyng.widgetsack.play`. */
export const kindOf = (action) => action.slice(PREFIX.length);

const number = (value, fallback, min, max) => {
	const given = value === '' || value === null || value === undefined ? NaN : Number(value);
	return Number.isFinite(given) ? Math.min(max, Math.max(min, given)) : fallback;
};
/** What one step of a dial, or a press of a key, changes. */
export const stepOf = (kind, settings) =>
	kind === 'play' ? number(settings.step, 5, 1, 60) : number(settings.step, 2, 1, 25);
export const presetOf = (settings) => number(settings.level, 50, 0, 100);

export const clock = (seconds) => {
	const whole = Math.max(0, Math.floor(seconds));
	const hours = Math.floor(whole / 3600);
	const minutes = Math.floor(whole / 60) % 60;
	const pad = (n) => String(n).padStart(2, '0');
	return hours ? `${hours}:${pad(minutes)}:${pad(whole % 60)}` : `${minutes}:${pad(whole % 60)}`;
};

const percent = (level) => `${Math.round(level)}%`;
const icon = (name) => `images/key-${name}.svg`;
const volumeIcon = (volume) => icon(volume.muted ? 'mute' : 'volume');

/**
 * What to show: `state` and `title` of a key, `image` when it isn't the state's own, `feedback` of a dial.
 * `state` is null while widgetsack can't be reached; `level` is the brightness of the chosen monitor, null
 * when it isn't known.
 */
export function look({ kind, dial, settings }, state, level = null) {
	if (dial) return { feedback: dialLook(kind, state, level) };
	if (!state) return { state: 0, title: ['next', 'previous', 'studio'].includes(kind) ? '' : 'Off' };
	switch (kind) {
		case 'play':
			return { state: state.playing?.playing ? 1 : 0, title: '' };
		case 'volume': {
			const { volume } = state;
			const does = settings.does ?? 'mute';
			const title = !volume ? 'No sound' : volume.muted ? 'Muted' : percent(volume.level);
			if (does === 'mute') return { state: 0, title, image: volume ? volumeIcon(volume) : icon('volume') };
			return { state: 0, title, image: icon(does === 'up' ? 'volume-up' : 'volume-down') };
		}
		case 'brightness':
			return { state: 0, title: percent(presetOf(settings)) };
		case 'layout': {
			const layout = state.layouts.find(({ id }) => id === settings.layout);
			return { state: layout?.on ? 1 : 0, title: layout?.name ?? 'Choose one' };
		}
		case 'awake':
			return { state: state.awake.active ? 1 : 0, title: '' };
		default:
			return { state: 0, title: '' };
	}
}

function dialLook(kind, state, level) {
	const shown = (title, name, value, bar) => ({
		title,
		icon: `images/dial-${name}.svg`,
		value,
		indicator: { value: Math.round(Math.min(100, Math.max(0, bar))) }
	});
	if (kind === 'play') {
		const track = state?.playing;
		if (!track) return shown(state ? 'Nothing plays' : 'widgetsack is off', 'play', '', 0);
		return shown(
			track.title || track.artist || 'Unknown track',
			track.playing ? 'pause' : 'play',
			clock(track.position),
			track.duration ? (track.position / track.duration) * 100 : 0
		);
	}
	if (kind === 'volume') {
		const volume = state?.volume;
		if (!volume) return shown(state ? 'No sound output' : 'widgetsack is off', 'volume', '', 0);
		const value = volume.muted ? 'Muted' : percent(volume.level);
		return shown('Volume', volume.muted ? 'mute' : 'volume', value, volume.muted ? 0 : volume.level);
	}
	if (!state) return shown('widgetsack is off', 'brightness', '', 0);
	return shown('Brightness', 'brightness', level === null ? '–' : percent(level), level ?? 0);
}

/** What a press asks for: a path and body, or null for nothing. */
export function press({ kind, settings }, state) {
	const media = (action) => ({ path: '/media', body: { action, source: state?.playing?.source } });
	switch (kind) {
		case 'play':
			return media('playpause');
		case 'next':
		case 'previous':
			return media(kind);
		case 'volume': {
			const does = settings.does ?? 'mute';
			if (does === 'mute') return { path: '/volume', body: { mute: 'toggle' } };
			const step = stepOf('volume', settings);
			return { path: '/volume', body: { change: does === 'up' ? step : -step } };
		}
		case 'brightness':
			return {
				path: '/brightness',
				body: { monitor: settings.monitor ?? '', level: presetOf(settings) }
			};
		case 'layout':
			return settings.layout ? { path: '/layout', body: { id: settings.layout } } : null;
		case 'awake':
			return {
				path: '/awake',
				body: { on: !state?.awake.active, minutes: number(settings.minutes, 0, 0, 10080) }
			};
		case 'studio':
			return { path: '/studio', body: {} };
		default:
			return null;
	}
}

/** What turning a dial by `ticks` asks for, and how to show it at once: the answer takes a moment. */
export function turn({ kind, settings }, ticks, state, level = null) {
	const change = ticks * stepOf(kind, settings);
	const within = (value, max = 100) => Math.min(max, Math.max(0, value));
	if (kind === 'play') {
		const track = state?.playing;
		// Without a length there is no end to stay before.
		if (!track?.duration) return null;
		const position = within(track.position + change, track.duration);
		return {
			path: '/media',
			body: { action: 'seek', source: track.source, value: position },
			state: { ...state, playing: { ...track, position } }
		};
	}
	if (kind === 'volume') {
		if (!state?.volume) return null;
		const to = within(state.volume.level + change);
		return {
			path: '/volume',
			body: { level: to },
			state: { ...state, volume: { level: to, muted: false } }
		};
	}
	if (level === null) return null;
	const to = within(level + change);
	return {
		path: '/brightness',
		body: { monitor: settings.monitor ?? '', level: to },
		state,
		level: to
	};
}
