// Tells about a new version over the bottom of Studio. Not now hides it until Studio is next opened,
// Skip until the version after it. Settings, About turns the check off.
import { useState } from 'react';
import { openReleasePage, putUpdateAside, updateAsideStore, useAppUpdate } from '../appUpdate';
import { updateToTell } from '../core/updateNotice';
import { useStore } from '../../stores/createStore';
import { Action } from './kit';

export default function UpdateToast({ onSettings }: { onSettings: () => void }) {
	const update = useAppUpdate();
	const [later, setLater] = useState<string | null>(null);
	const found = updateToTell(update, useStore(updateAsideStore));
	const version = found === later ? null : found;
	return (
		<div className="st st-toasts" role="status">
			{version && (
				<div className="st-toast">
					<span>Version {version} is available.</span>
					<Action tone="primary" onClick={() => void openReleasePage(update!.url)}>
						Download
					</Action>
					<Action
						tone="quiet"
						title="Hide until you next open Studio"
						onClick={() => setLater(version)}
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
				</div>
			)}
		</div>
	);
}
