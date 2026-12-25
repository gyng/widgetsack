import { expect, it } from 'vitest';
import {
	inboxItems,
	needsApproval,
	usedBy,
	usesPlugin,
	visibleCommand,
	type InboxFacts,
	type Saved
} from './inbox';

const saved = (...parts: unknown[]): Saved => ({ parts, defs: [], claudeBlocked: false });
const blocked = (...parts: unknown[]): Saved => ({ ...saved(...parts), claudeBlocked: true });
const facts = (some: Partial<InboxFacts>): InboxFacts => ({
	saved: saved(),
	claudeSettings: true,
	activated: () => false,
	packages: [],
	plugins: [],
	usage: {},
	update: null,
	...some
});
const usage = (...providers: object[]) => ({ type: 'aiusage', config: { providers } });
const command = (text: string) => usage({ source: 'command', command: text });
const ids = (some: Partial<InboxFacts>) => inboxItems(facts(some)).map((item) => item.id);

it('finds usage widgets and sensors anywhere in what is saved', () => {
	const used = usedBy(
		saved(
			{ monitors: { default: { floating: [{ unit: usage({ source: 'omp' }) }] } } },
			[{ sensor: 'ai.codex.week' }, { text: '{{ ai.claude.session }}' }, 'air.claude.x', 3],
			'https://ai.claude.com and ai.codex.'
		)
	);
	expect(used.accounts.map(({ provider }) => provider.source)).toEqual(['omp']);
	expect(used.sensors).toEqual(['codex', 'claude']);
	expect(usedBy(saved('https://ai.claude.com', 'Made with ai.codex.')).sensors).toEqual([]);
	expect(usedBy(saved('{100-ai.claude.week/ai.codex.week}')).sensors).toEqual(['claude', 'codex']);
});

it('reads a group from its definition, not from its own copy', () => {
	const defs = [
		{ id: 'loop', child: { def: 'loop', children: [command('new')] } },
		{ id: 'unused', child: command('unused') }
	];
	const parts = [
		{ def: 'loop', child: command('old') },
		{ def: 'gone', child: command('own') }
	];
	const found = usedBy({ parts, defs }).accounts.map(({ provider }) => provider.command);
	expect(found).toEqual(['new', 'own']);
});

it('knows which plugins are in use', () => {
	const used = usedBy(
		saved({ type: 'weather' }, 'stock.AAPL.price', 'https://rss.example', 'My mqtt.')
	);
	expect(usesPlugin(used, ['weather'], 'weather.status')).toBe(true);
	expect(usesPlugin(used, ['stockticker'], 'stocks.status')).toBe(true);
	expect(usesPlugin(used, ['rss'], 'rss.status')).toBe(false);
	expect(usesPlugin(used, [], 'mqtt.status')).toBe(false);
});

it('asks for Claude only when something shows it and it is blocked', () => {
	const widget = { type: 'aiusage' }; // the default accounts have Claude
	expect(ids({ saved: blocked(widget) })).toEqual(['claude']);
	expect(ids({ saved: blocked('ai.claude.week') })).toEqual(['claude']);
	expect(ids({ saved: saved(widget) })).toEqual([]);
	expect(ids({ saved: blocked() })).toEqual([]);
	for (const other of [
		{ source: 'claude', enabled: false },
		{ source: 'claude', account: 'work' },
		{ source: 'codex' }
	])
		expect(ids({ saved: blocked(usage(other)) })).toEqual([]);
});

it('asks once for each command that is not activated', () => {
	const both = blocked(
		usage({ source: 'command', command: 'a' }, { source: 'claude', command: 'a' }),
		usage({ source: 'command', command: 'b' }, { source: 'command', command: ' ' })
	);
	expect(ids({ saved: both })).toEqual(['command:a', 'command:b']);
	expect(ids({ saved: both, activated: (p) => p.command === 'a' })).toEqual(['command:b']);
});

it('tests a command with the time its widget gives it', () => {
	const slow = command('x');
	const [item] = inboxItems(
		facts({ saved: saved({ ...slow, config: { ...slow.config, timeout: 45 } }) })
	);
	expect(item).toMatchObject({ kind: 'command', timeout: 45 });
});

it('spells out characters that could hide part of a command', () => {
	expect(visibleCommand('a\u202Eb\u200B\n\tc – é')).toBe('a\\u{202e}b\\u{200b}\n\tc – é');
});

it('lists approvals first, then problems and the update', () => {
	const items = inboxItems(
		facts({
			saved: saved('ai.codex.week'),
			packages: [
				{ id: 'p', name: 'Moon', error: null, pendingConsent: ['network'] },
				{ id: 'q', name: 'Tide', error: 'bad manifest', pendingConsent: [] }
			],
			plugins: [
				{ id: 'home-assistant', name: 'Home Assistant', status: 'auth_failed' },
				{ id: 'mqtt', name: 'MQTT', status: 'connected' },
				{ id: 'rss', name: 'RSS', status: null }
			],
			usage: { codex: 'Codex CLI could not start.' },
			update: '9.0.0'
		})
	);
	expect(
		items.map((item) => [needsApproval(item), 'title' in item ? item.title : item.kind])
	).toEqual([
		[true, 'package'],
		[false, 'Home Assistant'],
		[false, 'Tide'],
		[false, 'Codex usage'],
		[false, 'update']
	]);
	expect(items[1]).toMatchObject({ opens: { plugin: 'home-assistant' } });
	expect(items[3]).toMatchObject({ opens: null });
});

it('leaves out usage that works, and a Claude problem that the approval explains', () => {
	const week = saved('ai.claude.week');
	expect(ids({ saved: week, usage: { claude: 'ok' } })).toEqual([]);
	expect(ids({ saved: week, usage: { claude: null } })).toEqual([]);
	expect(ids({ saved: { ...week, claudeBlocked: true }, usage: { claude: 'expired' } })).toEqual([
		'claude'
	]);
	for (const [claudeSettings, opens] of [
		[true, 'general'],
		[false, null]
	] as const)
		expect(
			inboxItems(facts({ saved: week, claudeSettings, usage: { claude: 'expired' } }))
		).toMatchObject([{ id: 'Claude usage:expired', opens }]);
});
