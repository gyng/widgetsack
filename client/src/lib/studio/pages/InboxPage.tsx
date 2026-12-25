// Inbox: what needs the user's approval, then messages. The app's log is its other view.
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../../../stores/createStore';
import { appUpdateStore, openReleasePage } from '../../appUpdate';
import { inboxText, needsApproval, type InboxItem, type ProblemPlace } from '../../core/inbox';
import LogPanel from '../../widgets/LogPanel';
import { Action, Actions, Busy, Head, Label, Note, Views } from '../kit';
import { allowItem, reviewPackage } from '../inboxActions';
import { dismiss, runItem, runsStore } from '../inboxState';

/** The main button, what it does, and what to say meanwhile. A failure is shown. */
type Main = { action: string; run: () => unknown; busy?: string };

function mainOf(item: InboxItem, onOpen: (place: ProblemPlace) => void): Main | null {
	switch (item.kind) {
		case 'claude':
			return { action: 'Allow', busy: 'Waiting for macOS…', run: () => allowItem(item) };
		case 'command':
			return { action: 'Allow', busy: 'Testing…', run: () => allowItem(item) };
		case 'package':
			return { action: 'Review', run: () => reviewPackage(item) };
		case 'update':
			return {
				action: 'Download',
				run: async () => {
					if (!(await openReleasePage(appUpdateStore.getSnapshot()!.url)))
						throw new Error('The download page didn’t open.');
				}
			};
		case 'problem': {
			const place = item.opens;
			return place && { action: 'Open settings', run: () => onOpen(place) };
		}
	}
}

const VIEWS = [
	{ value: 'waiting', name: 'Waiting' },
	{ value: 'logs', name: 'Logs' }
] as const;

function Row({ item, onOpen }: { item: InboxItem; onOpen: (place: ProblemPlace) => void }) {
	const { busy, error } = useStore(runsStore)[item.id] ?? { busy: false, error: '' };
	const main = mainOf(item, onOpen);
	const { title, text, command } = inboxText(item);
	return (
		<li className="st-message">
			<h3>{title}</h3>
			<div className="st-note">
				{text}
				{command !== undefined && <code>{command}</code>}
			</div>
			{busy && main?.busy && <Busy>{main.busy}</Busy>}
			{error && <Note tone="error">{error}</Note>}
			<Actions>
				{main && (
					<Action
						tone={needsApproval(item) ? 'primary' : undefined}
						disabled={busy}
						onClick={() => void runItem(item.id, main.run)}
					>
						{main.action}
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
	const [view, setView] = useState<'waiting' | 'logs'>('waiting');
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
			<Views label="Show" options={VIEWS} value={view} onChange={setView} />
			{view === 'logs' ? (
				<LogPanel />
			) : (
				<>
					{!items.length && <Note live>Nothing is waiting for you.</Note>}
					{list('Needs your approval', items.filter(needsApproval))}
					{list(
						'Messages',
						items.filter((item) => !needsApproval(item))
					)}
				</>
			)}
		</div>
	);
}
