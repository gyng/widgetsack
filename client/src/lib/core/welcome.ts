// The sets of widgets that come with the app: what a new user can start from, and the built-in layouts
// under Saved and shared. Each replaces the monitor's widgets, so trying another is just another pick.
// They are for anyone: nothing in them needs an account, runs a command or changes the computer, and
// only weather and calendars want setting up.
import { container, emptyRoot, type Leaf, type MonitorLayout, type WidgetDef } from './layoutTree';
import { MUSIC_CSS, part, place, STARTER } from './starterPack';

export type WelcomeSet = {
	id: string;
	name: string;
	about: string;
	/** In grid mode; opening it on a monitor fits it into the cells there. */
	make: () => MonitorLayout;
};

/** A widget and how many cells it spans, across and down. */
type Piece = [def: WidgetDef, across: number, down: number];

// Roughly the cells of any screen (cells.ts). Fitting rounds to the real ones.
const PITCH = 160;
const GAP = 24;
/** Right of any screen: fitting brings it to the last columns. */
const FAR = 100_000;
/** Kept a little small, so that no widget needs one more cell where they are narrow. */
const size = (cells: number) => cells * 150 - GAP;

function column(x: number, pieces: Piece[]): Leaf[] {
	let row = 0;
	return pieces.map(([def, across, down]) => {
		const y = GAP + row * PITCH;
		row += down;
		return place(def, { x, y, w: size(across), h: size(down) });
	});
}

type Look = { config?: Record<string, unknown>; css?: string };
const one = (type: string, { config = {}, css }: Look = {}): WidgetDef => {
	const id = `set-${type}`;
	const box = { w: size(2), h: size(1) };
	const child = container(`${id}-root`, 'col', [part(id, type, config, { ...box, css })]);
	return { id, name: type, size: box, child };
};

/** Two columns, at the left and right edges: the middle is where windows and the wallpaper are. */
const sides = (left: Piece[], right: Piece[]) => (): MonitorLayout => ({
	root: emptyRoot(),
	floating: [...column(GAP, left), ...column(FAR, right)],
	mode: 'grid'
});

const { time, network, music, system } = STARTER;
const agenda = one('agenda', { config: { maxRows: 3 } });

export const WELCOME_SETS: readonly WelcomeSet[] = [
	{
		id: 'starter',
		name: 'Starter',
		about: 'Time, music, system and network',
		make: sides(
			[
				[time, 2, 1],
				[music, 2, 2]
			],
			[
				[system, 2, 1],
				[network, 2, 1]
			]
		)
	},
	{
		id: 'desktop',
		name: 'Desktop',
		about: 'Time, calendar, system, disks',
		make: sides(
			[
				[time, 2, 1],
				[one('calendar'), 2, 2]
			],
			[
				[system, 2, 1],
				[one('disks'), 2, 1],
				[network, 2, 1]
			]
		)
	},
	{
		id: 'work',
		name: 'Work',
		about: 'Agenda, focus timer, tasks and alerts',
		make: sides(
			[
				[time, 2, 1],
				[agenda, 2, 2]
			],
			[
				[
					one('timer', {
						css: '.timer { align-items: flex-start; }\n.timer-btn { justify-items: start; }'
					}),
					2,
					1
				],
				[one('checklist'), 2, 2],
				// Last: it takes no visible space until something needs attention.
				[one('alerts'), 2, 1]
			]
		)
	},
	{
		id: 'gaming',
		name: 'Gaming',
		about: 'GPU, history, ping and music',
		make: sides(
			[
				[time, 2, 1],
				[one('gpu'), 2, 1],
				[one('history', { config: { label: 'CPU / GPU', showThreshold: true } }), 2, 1]
			],
			[
				[one('nowplaying', { css: MUSIC_CSS }), 2, 2],
				[one('ping'), 2, 1]
			]
		)
	},
	{
		id: 'home',
		name: 'Home',
		about: 'Weather, agenda, music and tasks',
		make: sides(
			[
				[time, 2, 1],
				[one('weather'), 2, 1],
				[agenda, 2, 2]
			],
			[
				[music, 2, 2],
				[one('checklist', { config: { label: 'Home tasks' } }), 2, 2]
			]
		)
	},
	{
		id: 'minimal',
		name: 'Minimal',
		about: 'Time, network speed and CPU',
		make: sides(
			[
				[time, 2, 1],
				[network, 2, 1],
				[
					one('history', { config: { sensorIds: 'cpu.total', showStats: false, label: 'CPU' } }),
					2,
					1
				]
			],
			[]
		)
	},
	{ id: 'empty', name: 'Empty', about: 'Add widgets one at a time', make: sides([], []) }
];
