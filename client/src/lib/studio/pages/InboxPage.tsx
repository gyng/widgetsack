// Inbox: what needs the user's approval, then messages.
import { useEffect, useRef, type ReactNode } from 'react';
import { useStore } from '../../../stores/createStore';
import { appUpdateStore, openReleasePage, setClaudeKeychain } from '../../appUpdate';
import { needsApproval, visibleCommand, type InboxItem, type ProblemPlace } from '../../core/inbox';
import { readAiUsage } from '../../widgets/plugins/ai-usage-commands';
import { approveUsageCommand, requestUsageRefresh } from '../../widgets/plugins/ai-usage-source';
import { togglePackage } from '../../widgets/plugins/packages';
import { Action, Actions, Busy, Head, Label, Note } from '../kit';
import { dismiss, runItem, runsStore } from '../inboxState';

type Entry = {
	title: string;
	text: ReactNode;
	/** The main button, what it does, and what to say meanwhile. A failure is shown. */
	action?: string;
	run?: () => unknown;
	busy?: string;
};

function entryOf(item: InboxItem, onOpen: (place: ProblemPlace) => void): Entry {
	switch (item.kind) {
		case 'claude':
			return {
				title: 'Claude usage',
				text: 'A widget or reading shows how much of your Claude plan is used. For that, widgetsack reads Claude Code’s login from the Keychain, and never changes it. macOS asks you next: choose Always Allow.',
				action: 'Allow',
				busy: 'Waiting for macOS…',
				run: async () => {
					await setClaudeKeychain(true);
					requestUsageRefresh();
				}
			};
		case 'command':
			return {
				title: `${item.provider.label} usage command`,
				text: (
					<>
						An AI Usage widget wants to run this on your computer every time it refreshes. Allow it
						only if you know what it does. It is run once first, and allowed if that works.
						<code>{visibleCommand(item.provider.command)}</code>
					</>
				),
				action: 'Allow',
				busy: 'Testing…',
				run: async () => {
					await readAiUsage(item.provider, item.timeout);
					approveUsageCommand(item.provider);
				}
			};
		case 'package':
			return {
				title: item.name,
				text: `This package changed. Until you approve it, these parts stay off: ${item.parts.join(', ')}.`,
				action: 'Review',
				run: () => togglePackage(item.packageId, true, (message) => window.confirm(message))
			};
		case 'update':
			return {
				title: `Version ${item.version} is available`,
				text: 'The download page lists what changed.',
				action: 'Download',
				run: async () => {
					if (!(await openReleasePage(appUpdateStore.getSnapshot()!.url)))
						throw new Error('The download page didn’t open.');
				}
			};
		case 'problem':
			return {
				title: item.title,
				text: item.text,
				...(item.opens && { action: 'Open settings', run: () => onOpen(item.opens!) })
			};
	}
}

function Row({ item, onOpen }: { item: InboxItem; onOpen: (place: ProblemPlace) => void }) {
	const { busy, error } = useStore(runsStore)[item.id] ?? { busy: false, error: '' };
	const entry = entryOf(item, onOpen);
	return (
		<li className="st-message">
			<h3>{entry.title}</h3>
			<div className="st-note">{entry.text}</div>
			{busy && entry.busy && <Busy>{entry.busy}</Busy>}
			{error && <Note tone="error">{error}</Note>}
			<Actions>
				{entry.run && (
					<Action
						tone={needsApproval(item) ? 'primary' : undefined}
						disabled={busy}
						onClick={() => void runItem(item.id, entry.run!)}
					>
						{entry.action}
					</Action>
				)}
				<Action
					tone="quiet"
					title="Hide until you next open Studio"
					disabled={busy}
					onClick={() => dismiss(item.id)}
				>
					{needsApproval(item) ? 'Not now' : 'Dismiss'}
				</Action>
			</Actions>
		</li>
	);
}

export default function InboxPage({
	items,
	onOpen
}: {
	items: InboxItem[];
	onOpen: (place: ProblemPlace) => void;
}) {
	// A button that is pressed is turned off or leaves, and the focus with it: go on from the top.
	const runs = useStore(runsStore);
	const page = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (document.activeElement === document.body) page.current!.focus();
	}, [items.length, runs]);
	const list = (title: string, some: InboxItem[]) =>
		some.length > 0 && (
			<>
				<Label>{title}</Label>
				<ul className="st-messages" aria-label={title}>
					{some.map((item) => (
						<Row key={item.id} item={item} onOpen={onOpen} />
					))}
				</ul>
			</>
		);
	return (
		<div ref={page} tabIndex={-1} className="st-inbox">
			<Head title="Inbox" />
			{!items.length && <Note live>Nothing is waiting for you.</Note>}
			{list('Needs your approval', items.filter(needsApproval))}
			{list(
				'Messages',
				items.filter((item) => !needsApproval(item))
			)}
		</div>
	);
}
