// Turns the agent connection on or off from the left column, without opening its page.
import { useEffect, useState } from 'react';
import { useStore } from '../../stores/createStore';
import { loadMcp, mcpStore, setMcp } from '../mcpState';
import { Switch } from './kit';

type Props = {
	/** The change didn't work, and the MCP page says why. */
	onFail: () => void;
	label?: string;
};

export default function McpSwitch({ onFail, label = 'Let agents connect' }: Props) {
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
			aria-label={label}
			title={label}
			checked={status?.enabled ?? false}
			disabled={busy || !status}
			onChange={(event) => void change(event.target.checked)}
		/>
	);
}

const INVITE = 'Let your AI agent build it with MCP';

/** The other way to fill an empty screen. */
export function McpInvite({ onFail }: { onFail: () => void }) {
	return (
		<>
			<span className="empty-or">or</span>
			<label className="empty-mcp">
				{INVITE}
				<McpSwitch onFail={onFail} label={INVITE} />
			</label>
		</>
	);
}
