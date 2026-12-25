// What waits for the user: things that need their approval, then messages. Pure: the facts come from
// studio/useInbox.ts.
import { usageProviders, type UsageProvider } from './aiUsage';

export type InboxItem =
	/** macOS: an AI Usage widget or sensor wants Claude Code's login. */
	| { kind: 'claude'; id: string }
	/** A usage command that has not been activated on this computer. */
	| { kind: 'command'; id: string; provider: UsageProvider; timeout?: number }
	/** An enabled package whose new or changed parts are held back. */
	| { kind: 'package'; id: string; packageId: string; name: string; parts: string[] }
	| { kind: 'update'; id: string; version: string }
	| { kind: 'problem'; id: string; title: string; text: string; opens: ProblemPlace | null };

/** Where a problem is solved. */
export type ProblemPlace = { plugin: string } | 'plugins' | 'general';

/** What is on the desktop, in the menu bar and in the tray. */
export type Saved = {
	/** Anything that can hold widgets or sensor ids. */
	parts: unknown[];
	/** What groups in `parts` are made of. */
	defs: { id: string; child: unknown }[];
	/** Claude's usual login needs a permission here that it does not have. */
	claudeBlocked: boolean;
};

export type InboxFacts = {
	saved: Saved;
	/** Whether Settings has something about Claude's login: on a Mac. */
	claudeSettings: boolean;
	activated: (provider: UsageProvider) => boolean;
	packages: { id: string; name: string; error: string | null; pendingConsent: string[] }[];
	/** Only those that something saved uses. */
	plugins: { id: string; name: string; status: string | null }[];
	/** What `ai.<source>.status` says, for the sources asked for. */
	usage: Record<string, string | null>;
	/** The new version, unless skipped. */
	update: string | null;
};

/** What saved widgets read: their types, their usage accounts, and every text that may name a sensor. */
export type Used = {
	types: Set<string>;
	accounts: { provider: UsageProvider; timeout?: number }[];
	texts: string[];
	/** The `ai.*` sources read as sensors. */
	sensors: string[];
};

export function usedBy({ parts, defs }: Pick<Saved, 'parts' | 'defs'>): Used {
	const used: Used = { types: new Set(), accounts: [], texts: [], sensors: [] };
	const seen = new Set<string>();
	const visit = (value: unknown): void => {
		if (typeof value === 'string') used.texts.push(value);
		else if (Array.isArray(value)) value.forEach(visit);
		else if (value && typeof value === 'object') {
			const { type, config, def, child, ...rest } = value as Record<string, unknown>;
			if (typeof type === 'string') used.types.add(type);
			if (type === 'aiusage') {
				const { providers, timeout } = (config ?? {}) as { providers?: unknown; timeout?: unknown };
				for (const provider of usageProviders(providers))
					if (provider.enabled)
						used.accounts.push({
							provider,
							...(typeof timeout === 'number' ? { timeout } : {})
						});
			}
			// As the solver does (resolveGroup): a definition replaces the copy inside the group.
			const known = defs.find((d) => d.id === def);
			if (!known) visit(child);
			else if (!seen.has(known.id)) {
				seen.add(known.id);
				visit(known.child);
			}
			visit(config);
			Object.values(rest).forEach(visit);
		}
	};
	visit(parts);
	const sources = used.texts.flatMap((text) =>
		[...text.matchAll(/(?<![\w.]|\/\/)ai\.(claude|codex)\.\w/g)].map(([, source]) => source)
	);
	return { ...used, sensors: [...new Set(sources)] };
}

/** Whether something saved shows this plugin: one of its widgets, or a sensor named as its status is. */
export function usesPlugin(used: Used, types: string[], statusSensor: string): boolean {
	const stem = statusSensor.split('.')[0].replace(/s$/, '');
	const sensor = new RegExp(`(?<![\\w.]|//)${stem}s?\\.\\w`);
	return types.some((type) => used.types.has(type)) || used.texts.some((text) => sensor.test(text));
}

/** A command as it is, with the characters that could hide part of it spelled out. */
export const visibleCommand = (command: string): string =>
	command.replace(/[^\P{C}\n\t]/gu, (c) => `\\u{${c.codePointAt(0)!.toString(16)}}`);

const PROBLEMS: Record<string, string> = {
	error: 'It can’t connect. Check its settings.',
	auth_failed: 'Its token was rejected. Save a new one.'
};

/** Approvals first. An id holds the text too, so that a dismissed message comes back when it says something else. */
export function inboxItems(facts: InboxFacts): InboxItem[] {
	const { accounts, sensors } = usedBy(facts.saved);
	const items: InboxItem[] = [];
	const claude =
		sensors.includes('claude') ||
		// A profile of its own is never read from the Keychain.
		accounts.some(({ provider: p }) => p.source === 'claude' && !p.account && !p.command.trim());
	const blocked = facts.saved.claudeBlocked && claude;
	if (blocked) items.push({ kind: 'claude', id: 'claude' });
	const commands = new Set<string>();
	for (const { provider, timeout } of accounts) {
		const { command } = provider;
		if (!command.trim() || commands.has(command) || facts.activated(provider)) continue;
		commands.add(command);
		items.push({ kind: 'command', id: `command:${command}`, provider, timeout });
	}
	for (const { id, name, pendingConsent: parts } of facts.packages)
		if (parts.length)
			items.push({
				kind: 'package',
				id: `package:${id}:${parts.join()}`,
				packageId: id,
				name,
				parts
			});

	const problem = (title: string, text: string, opens: ProblemPlace | null) =>
		items.push({ kind: 'problem', id: `${title}:${text}`, title, text, opens });
	for (const { id, name, status } of facts.plugins)
		if (status && PROBLEMS[status]) problem(name, PROBLEMS[status], { plugin: id });
	for (const { name, error } of facts.packages) if (error) problem(name, error, 'plugins');
	for (const source of sensors) {
		const status = facts.usage[source];
		if (!status || status === 'ok' || (source === 'claude' && blocked)) continue;
		if (source === 'claude')
			problem('Claude usage', status, facts.claudeSettings ? 'general' : null);
		else problem('Codex usage', status, null);
	}
	if (facts.update)
		items.push({ kind: 'update', id: updateId(facts.update), version: facts.update });
	return items;
}

/** An item in words, for its page and for agents. */
export function inboxText(item: InboxItem): { title: string; text: string; command?: string } {
	switch (item.kind) {
		case 'claude':
			return {
				title: 'Claude usage',
				text: 'A widget or reading shows how much of your Claude plan is used. For that, widgetsack reads Claude Code’s login from the Keychain, and never changes it. macOS asks you next: choose Always Allow.'
			};
		case 'command':
			return {
				title: `${item.provider.label} usage command`,
				text: 'An AI Usage widget wants to run this on your computer every time it refreshes. Allow it only if you know what it does. It is run once first, and allowed if that works.',
				command: visibleCommand(item.provider.command)
			};
		case 'package':
			return {
				title: item.name,
				text: `This package changed. Until you approve it, these parts stay off: ${item.parts.join(', ')}.`
			};
		case 'update':
			return {
				title: `Version ${item.version} is available`,
				text: 'The download page lists what changed.'
			};
		case 'problem':
			return { title: item.title, text: item.text };
	}
}

export const updateId = (version: string): string => `update:${version}`;

export type Approval = Extract<InboxItem, { kind: 'claude' | 'command' | 'package' }>;
export const needsApproval = (item: InboxItem): item is Approval =>
	item.kind === 'claude' || item.kind === 'command' || item.kind === 'package';
