// Turns the agent connection on or off from the left column, without opening its page.
import { useEffect, useState } from 'react';
import { useStore } from '../../stores/createStore';
import { loadMcp, mcpStore, setMcp } from '../mcpState';
import { Switch } from './kit';

/** `onFail`: the change didn't work, and the MCP page says why. */
export default function McpSwitch({ onFail }: { onFail: () => void }) {
	const status = useStore(mcpStore);
	const [busy, setBusy] = useState(false);
	useEffect(() => void loadMcp(), []);
	const change = async (enabled: boolean) => {
		setBusy(true);
		if (!(await setMcp(enabled, status!.browserAccess, status!.yolo))) onFail();
		setBusy(false);
	};
	return (
		<Switch
			aria-label="Let agents connect"
			title="Let agents connect"
			checked={status?.enabled ?? false}
			disabled={busy || !status}
			onChange={(event) => void change(event.target.checked)}
		/>
	);
}
