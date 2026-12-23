// The agent connection (MCP): on/off, a prompt that lets the user's own agent set itself up, and the
// rare parts (manual setup, browser access) behind sections. Shown in Settings.
import { useEffect, useRef, useState } from 'react';
import { mcpSetPreferences, mcpStatus, type McpStatus } from '../bridge/mcp';
import { copyToClipboard } from '../overlay';
import { Action, Actions, Field, Note, Switch, TextArea } from '../studio/kit';
import { SubSection } from './settingsRows';

export default function McpSettingsPanel() {
	const [status, setStatus] = useState<McpStatus | null>(null);
	const [busy, setBusy] = useState(false);
	const [message, setMessage] = useState('');
	const [error, setError] = useState('');
	const config = status ? JSON.stringify(status.config, null, 2) : '';
	const setupPrompt = status
		? `Set up Widgetsack as an MCP server for this agent, using this standard input/output (stdio) configuration:

${config}

Add or update only the widgetsack server in the appropriate MCP settings for this client. Preserve all other servers and settings. Use the executable and arguments shown above; no Node.js wrapper is needed.

Ask me to enable MCP in Widgetsack under Settings → Agent connection (MCP) if it is not enabled, and keep Widgetsack running. Reconnect the server and call studio_read to verify the connection. If this client needs a restart or cannot update its own MCP settings, explain the exact remaining step. Do not edit my widgets or layout during setup.`
		: '';
	const alive = useRef(true);
	useEffect(() => {
		alive.current = true;
		void mcpStatus()
			.then((value) => {
				if (alive.current) setStatus(value);
			})
			.catch((error) => {
				if (alive.current) setError(String(error));
			});
		return () => {
			alive.current = false;
		};
	}, []);
	const change = async (enabled: boolean, browserAccess: boolean) => {
		/* v8 ignore next -- both controls are disabled while a save is active. */
		if (busy) return;
		setBusy(true);
		setMessage('');
		setError('');
		try {
			const result = await mcpSetPreferences(enabled, browserAccess);
			if (alive.current) {
				setStatus(result);
				setMessage(
					browserAccess !== status!.browserAccess
						? 'Saved. Restart Widgetsack to apply the change.'
						: 'Saved.'
				);
			}
		} catch (error) {
			if (alive.current) setError(String(error));
		} finally {
			if (alive.current) setBusy(false);
		}
	};
	const copy = async (text: string, done: string, failed: string) => {
		setMessage('');
		setError('');
		const ok = await copyToClipboard(text);
		if (!alive.current) return;
		if (ok) setMessage(done);
		else setError(failed);
	};
	return (
		<>
			<div className="st-intro">
				<Note>
					Let Codex, Claude or another agent build widgets and edit your layout from its chat.
				</Note>
			</div>
			<Field label="Enable MCP">
				<Switch
					aria-label="Enable MCP"
					checked={status?.enabled ?? false}
					disabled={busy || !status}
					onChange={(event) => void change(event.target.checked, status!.browserAccess)}
				/>
			</Field>
			<div role="status">
				<Note>
					{status
						? status.running
							? `Listening at ${status.endpoint}`
							: 'MCP is off.'
						: error
							? ''
							: 'Checking MCP…'}
				</Note>
			</div>
			<Actions>
				<Action
					disabled={!status}
					title="Paste it into your agent's chat, and the agent sets up the connection"
					onClick={() =>
						void copy(setupPrompt, 'Setup prompt copied.', 'Could not copy the setup prompt.')
					}
				>
					Copy setup prompt
				</Action>
			</Actions>
			<Note>
				Paste the prompt into your agent’s chat. Keep Widgetsack running; Studio opens by itself
				when the agent needs it.
			</Note>
			<div role="status">{message && <Note tone="ok">{message}</Note>}</div>
			{error && <Note tone="error">{error}</Note>}

			<SubSection title="Read the prompt">
				<div className="st-prompt">
					<Note>{setupPrompt}</Note>
				</div>
			</SubSection>
			<SubSection title="Set up by hand">
				<Note>
					Add this to your agent’s MCP servers, then reconnect the agent. It starts the installed
					Widgetsack app; Node.js is not needed.
				</Note>
				{status && (
					<>
						<Field label="Configuration" stack>
							<TextArea
								code
								aria-label="MCP client configuration"
								readOnly
								rows={8}
								value={config}
							/>
						</Field>
						<Action
							disabled={!status.running}
							onClick={() =>
								void copy(config, 'MCP configuration copied.', 'Could not copy the configuration.')
							}
						>
							Copy MCP configuration
						</Action>
					</>
				)}
			</SubSection>
			<SubSection title="What your agent can do">
				<div className="st-prose">
					<Note>
						Add, arrange and style widgets, build custom HTML widgets, check sizes and clipping, and
						set up Home Assistant, AI providers and other plugins.
					</Note>
					<Note>
						You can undo layout edits, and they need Save. Plugin settings save at once. The agent
						never sees saved passwords or keys.
					</Note>
				</div>
			</SubSection>
			<SubSection title="Browser access" meta={status?.browserAccess ? 'on' : undefined}>
				<Field label="Allow browser tools">
					<Switch
						aria-label="Allow browser tools"
						checked={status?.browserAccess ?? false}
						disabled={busy || !status}
						onChange={(event) => void change(status!.enabled, event.target.checked)}
					/>
				</Field>
				<Note>
					Lets browser tools inspect and control Widgetsack’s windows through a local debugging
					port. Other programs on this computer can use the port too. Restart Widgetsack after you
					turn this on or off.
				</Note>
				{status?.browserUrl && <Note>Port address: {status.browserUrl}</Note>}
			</SubSection>
		</>
	);
}
