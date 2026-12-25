// Tells over the bottom of Studio that something needs approval, or that there is a new version. One
// at a time, approvals first. Both are in the Inbox too, so nothing shows while that is open.
import { useEffect, type ReactNode } from 'react';
import { openReleasePage, putUpdateAside, updateAsideStore, useAppUpdate } from '../appUpdate';
import { inboxText, needsApproval, updateId, type InboxItem } from '../core/inbox';
import { updateToTell } from '../core/updateNotice';
import { useStore } from '../../stores/createStore';
import { dismiss, dismissedStore, forgetTold, tell, toldStore } from './inboxState';
import { Action, Actions } from './kit';

type Props = {
	inbox: InboxItem[];
	inboxOpen: boolean;
	onInbox: () => void;
	onSettings: () => void;
};

const Toast = ({ text, children }: { text: string; children: ReactNode }) => (
	<div className="st-toast">
		<span>{text}</span>
		<Actions>{children}</Actions>
	</div>
);

export default function Toasts({ inbox, inboxOpen, onInbox, onSettings }: Props) {
	const update = useAppUpdate();
	const dismissed = useStore(dismissedStore);
	const found = updateToTell(update, useStore(updateAsideStore));
	const version = !found || dismissed.includes(updateId(found)) ? null : found;
	// By title, so a command that is still being typed is told once.
	const titles = inbox.filter(needsApproval).map((item) => inboxText(item).title);
	const told = useStore(toldStore);
	const fresh = titles.filter((title) => !told.includes(title));
	const key = fresh.join('\n');
	const waiting = titles.join('\n');
	useEffect(() => forgetTold(waiting.split('\n')), [waiting]);
	useEffect(() => {
		if (inboxOpen && key) tell(key.split('\n'));
	}, [inboxOpen, key]);

	let toast: ReactNode = null;
	if (inboxOpen) toast = null;
	else if (fresh.length)
		toast = (
			<Toast
				text={
					fresh.length === 1
						? `${fresh[0]} needs your approval.`
						: `${fresh.length} things need your approval.`
				}
			>
				<Action tone="primary" onClick={onInbox}>
					Open Inbox
				</Action>
				<Action tone="quiet" title="It stays in the Inbox" onClick={() => tell(fresh)}>
					Not now
				</Action>
			</Toast>
		);
	else if (version)
		toast = (
			<Toast text={`Version ${version} is available.`}>
				<Action tone="primary" onClick={() => void openReleasePage(update!.url)}>
					Download
				</Action>
				<Action
					tone="quiet"
					title="Hide until you next open Studio"
					onClick={() => dismiss(updateId(version))}
				>
					Not now
				</Action>
				<Action
					tone="quiet"
					title="Don’t show this version again"
					onClick={() => putUpdateAside(version)}
				>
					Skip
				</Action>
				<Action tone="quiet" onClick={onSettings}>
					Settings
				</Action>
			</Toast>
		);
	return (
		<div className="st st-toasts" role="status">
			{toast}
		</div>
	);
}
