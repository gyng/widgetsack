// Finding a widget or template by the words people use for it. The Add list and the MCP catalog share it.
import { didYouMean } from './closest';
import { getMeta } from './widget';

/** Other words for a widget or template, by type or template id. */
const WORDS: Record<string, string> = {
	readings:
		'cpu ram memory gpu processor usage stats performance temperature sensor meter number uptime',
	history: 'graph chart line trend usage',
	gpu: 'graphics card nvidia vram temperature',
	disks: 'storage drive space hdd ssd free',
	battery: 'power charge laptop',
	bluetooth: 'battery headphones earbuds headset mouse keyboard controller wireless',
	topproc: 'task manager process app busiest',
	procwatch: 'process running app program',
	recyclebin: 'trash bin rubbish',
	alerts: 'warning notification threshold',
	clock: 'time date day hour today',
	analogclock: 'time watch hands dial',
	worldclock: 'time zone city abroad international travel',
	calendar: 'date month week day',
	agenda: 'calendar events meetings schedule appointments ics',
	countdown: 'pomodoro deadline date timer',
	timer: 'stopwatch alarm countdown',
	sunmoon: 'sunrise sunset moon phase weather',
	checklist: 'todo task list tasks to-do reminders',
	note: 'sticky text memo reminder notes',
	nowplaying: 'music song track album artist spotify media player cover art',
	volume: 'sound audio speaker mute loudness',
	audioswitch: 'speaker headphones output device sound',
	audiomixer: 'sound app volume microphone mute',
	spectrum: 'music audio visualizer visualiser equalizer sound bars waveform oscilloscope ring',
	tempo: 'music beat rhythm song dj scale',
	pitch: 'music tuner tune frequency hz guitar voice',
	levels: 'music audio volume vu loudness db decibel peak',
	weather: 'temperature forecast rain outside outdoor',
	airquality: 'pollution pm2.5 uv aqi weather outside',
	rss: 'news headlines feed blog atom',
	ticker: 'stocks shares price market finance crypto',
	netconn: 'network connections ports traffic',
	ping: 'latency lag network host internet',
	wifi: 'wireless signal network internet',
	servicehealth: 'website uptime status server monitor http',
	aiusage: 'claude codex tokens quota limits credits',
	aichat: 'assistant chatbot claude gpt llm ask',
	assistant: 'prompt llm claude gpt summary',
	transcribe: 'voice dictation speech microphone record',
	button:
		'action click shortcut media home assistant press launcher launch open app program folder website link macro',
	lyrics: 'words text song karaoke sing spotify music lrc subtitles',
	launcher: 'dock shortcuts apps programs folders games start menu icons website bookmarks',
	command: 'terminal shell script run powershell zsh',
	brightness: 'monitor screen dim backlight display night',
	monitorswitch: 'display input screen kvm hdmi',
	keepawake: 'caffeine sleep insomnia screen awake',
	text: 'number value label sensor',
	image: 'photo picture gif logo slideshow album frame',
	gauge: 'dial meter ring progress cpu ram memory',
	iframe: 'website web page browser embed',
	customhtml: 'code javascript css web',
	zone: 'area region empty space fences fancyzones snap tile window',
	bar: 'progress meter level',
	sparkline: 'graph chart line',
	'ha.sensor': 'home assistant smart home temperature humidity',
	'ha.binary_sensor': 'home assistant smart home door window motion',
	'ha.light': 'home assistant smart home lamp lights brightness bulb',
	'ha.switch': 'home assistant smart home plug toggle outlet',
	'ha.fan': 'home assistant smart home speed',
	'ha.climate': 'home assistant smart home thermostat heating cooling ac temperature',
	'ha.cover': 'home assistant smart home blinds curtains garage shutter',
	'ha.lock': 'home assistant smart home door',
	'ha.scene': 'home assistant smart home mood lights',
	'ha.input': 'home assistant smart home helper',
	'ha.media_player': 'home assistant smart home music speaker tv'
};

const split = (text: string) =>
	text
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean);
/** "lights" also finds "light". */
const stem = (word: string) => (word.length > 3 ? word.replace(/s$/, '') : word);

export type Searchable = {
	/** Its own name, where a part of a word is enough: "list" finds Checklist. */
	name: string;
	/** Its widget type or template id. */
	id?: string;
	about?: (string | undefined)[];
};

/** How many of the words in `query` find this. */
export function wordsFound(words: readonly string[], { name, id, about = [] }: Searchable): number {
	const label = name.toLowerCase();
	const all = [name, id, id && WORDS[id], ...about].flatMap((text) => split(text ?? ''));
	const joined = split(name).join('');
	return words.filter((raw) => {
		const word = stem(raw);
		return (
			(word.length > 3 && label.includes(word)) ||
			joined.startsWith(word) ||
			all.some((known) => known.startsWith(word))
		);
	}).length;
}

export const searchWords = (query: string): string[] => split(query);

/** Whether every word of the query finds this. An empty query finds everything. */
export const finds = (query: string, item: Searchable): boolean => {
	const words = searchWords(query);
	return wordsFound(words, item) === words.length;
};

/** A widget type as something to search. */
export const searchableWidget = (type: string, group?: string): Searchable => {
	const meta = getMeta(type);
	return { name: meta?.label ?? type, id: type, about: [meta?.description, group] };
};

/** Words people put around what they look for. */
const FILLER = new Set(
	'a an and any are at can for from give have i in is it like me my of on or please show some that the this to want what widget with you'.split(
		' '
	)
);
/** The words of a request that say what it is about. */
export const askedFor = (query: string): string[] => {
	const words = searchWords(query);
	const about = words.filter((word) => !FILLER.has(word));
	return about.length ? about : words;
};

/** For a widget type that doesn't exist: what the word finds, or else the closest name. */
export function didYouMeanWidget(type: string, types: readonly string[]): string {
	const found = types.filter((known) => finds(type, searchableWidget(known))).slice(0, 3);
	return found.length
		? ` Did you mean ${found.map((name) => `"${name}"`).join(' or ')}?`
		: didYouMean(type, types);
}
