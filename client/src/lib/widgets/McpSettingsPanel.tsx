// The agent connection (MCP): on/off, a prompt that lets the user's own agent set itself up, and what
// agents may do. Setting it up by hand is behind a section.
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../../stores/createStore';
import { loadMcp, mcpProblem, mcpStore, setMcp } from '../mcpState';
import { copyToClipboard } from '../overlay';
import Dialog from '../studio/Dialog';
import { Action, Actions, Field, Item, Label, Note, Switch, TextArea } from '../studio/kit';
import { SubSection } from './settingsRows';

/** Each asks for a result and leaves the how to the agent. */
const EXAMPLES = [
	'Look at my desktop and suggest three improvements. Wait for my choice.',
	'Put CPU, memory and GPU in the top right, with a small clock above them.',
	'Make a small panel for my disks that I can use again.',
	'Match the colors to my wallpaper, and check that everything stays readable.'
];

export default function McpSettingsPanel() {
	const [example, setExample] = useState('');
	const status = useStore(mcpStore);
	const problem = useStore(mcpProblem);
	const [busy, setBusy] = useState(false);
	const [asking, setAsking] = useState(false);
	const [message, setMessage] = useState('');
	const [error, setError] = useState('');
	const [copied, setCopied] = useState(false);
	const config = status ? JSON.stringify(status.config, null, 2) : '';
	const setupPrompt = status
		? `Set up Widgetsack as an MCP server for this agent, using this standard input/output (stdio) configuration:

${config}

Add or update only the widgetsack server in the appropriate MCP settings for this client. Preserve all other servers and settings. Use the executable and arguments shown above; no Node.js wrapper is needed.

Ask me to enable MCP in Widgetsack under MCP in the left column of Studio if it is not enabled, and keep Widgetsack running. Reconnect the server and call studio_read to verify the connection. If this client needs a restart or cannot update its own MCP settings, explain the exact remaining step. Do not edit my widgets or layout during setup.`
		: '';
	const alive = useRef(true);
	useEffect(() => {
		alive.current = true;
		void loadMcp();
		return () => {
			alive.current = false;
		};
	}, []);
	const change = async (enabled: boolean, browserAccess: boolean, yolo: boolean) => {
		/* v8 ignore next -- both controls are disabled while a save is active. */
		if (busy) return;
		setBusy(true);
		setMessage('');
		setCopied(false);
		setError('');
		const saved = await setMcp(enabled, browserAccess, yolo);
		if (!alive.current) return;
		setBusy(false);
		if (saved)
			setMessage(
				browserAccess !== status!.browserAccess
					? 'Saved. Restart Widgetsack to apply the change.'
					: 'Saved.'
			);
	};
	const copy = async (text: string, done: string, failed: string, prompt = false) => {
		setMessage('');
		setCopied(false);
		setError('');
		const ok = await copyToClipboard(text);
		if (!alive.current) return;
		setCopied(ok && prompt);
		if (ok) setMessage(done);
		else setError(failed);
	};
	const copyExample = async (text: string) => {
		const ok = await copyToClipboard(text);
		if (!alive.current) return;
		setExample(ok ? text : '');
		setError(ok ? '' : 'Could not copy the example.');
	};
	return (
		<>
			<div className="st-intro">
				<Note>
					Describe a widget or a layout to Codex, Claude or another agent, and watch it being built
					on your desktop.
				</Note>
			</div>
			<Label>1. Turn it on</Label>
			<Field label="Enable MCP">
				<Switch
					aria-label="Enable MCP"
					checked={status?.enabled ?? false}
					disabled={busy || !status}
					onChange={(event) =>
						void change(event.target.checked, status!.browserAccess, status!.yolo)
					}
				/>
			</Field>
			{status?.enabled && !status.running && !busy && (
				<Note tone="error">MCP couldn’t start. Turn it off and on to try again.</Note>
			)}
			<Label>2. Connect your agent</Label>
			<div className="st-intro">
				<Note>
					Paste this prompt into its chat, once. The agent sets itself up. Keep Widgetsack running.
				</Note>
				<Actions>
					<Action
						tone="primary"
						disabled={!status}
						onClick={() =>
							void copy(
								setupPrompt,
								'Setup prompt copied.',
								'Could not copy the setup prompt.',
								true
							)
						}
					>
						Copy setup prompt
					</Action>
				</Actions>
				<div role="status">{copied && <Note tone="ok">{message}</Note>}</div>
			</div>
			<Label>3. Ask for something</Label>
			<div className="st-intro">
				<Note>
					Say what you want to see and where, not which steps to take. Start with one block, then
					ask for changes to it. Select an example to copy it.
				</Note>
			</div>
			{EXAMPLES.map((text) => (
				<Item
					key={text}
					name={text}
					meta={example === text ? 'Copied' : undefined}
					onClick={() => void copyExample(text)}
				/>
			))}
			<Label>4. Check it, then keep it</Label>
			<div className="st-intro">
				<Note>
					Changes show at once. Undo in Studio takes back one step of the agent. Nothing is kept
					until you select Save, or tell the agent to save.
				</Note>
			</div>
			<Label>What agents may do</Label>
			<Field
				label="Yolo mode"
				help="Allow potentially risky commands without asking you. New plugin packages still wait in the Inbox for your review."
			>
				<Switch
					aria-label="Yolo mode"
					checked={status?.yolo ?? false}
					disabled={busy || !status}
					onChange={(event) => {
						if (event.target.checked) setAsking(true);
						else void change(status!.enabled, status!.browserAccess, false);
					}}
				/>
			</Field>
			{asking && (
				<Dialog title="Turn on yolo mode?" onClose={() => setAsking(false)}>
					<Note>Are you sure?</Note>
					<Actions>
						<Action tone="quiet" onClick={() => setAsking(false)}>
							Cancel
						</Action>
						<Action
							tone="primary"
							onClick={() => {
								setAsking(false);
								void change(status!.enabled, status!.browserAccess, true);
							}}
						>
							Turn on
						</Action>
					</Actions>
				</Dialog>
			)}
			<Field
				label="Allow browser tools"
				help="Opens a debugging port to Widgetsack’s windows, which other programs on this computer can use too. Needs a restart."
			>
				<Switch
					aria-label="Allow browser tools"
					checked={status?.browserAccess ?? false}
					disabled={busy || !status}
					onChange={(event) => void change(status!.enabled, event.target.checked, status!.yolo)}
				/>
			</Field>
			{/* Outside the label, so selecting the address doesn't flip the switch. */}
			{status?.browserUrl && <Note>Browser tools connect to {status.browserUrl}.</Note>}
			<div role="status">{message && !copied && <Note tone="ok">{message}</Note>}</div>
			{(error || problem) && <Note tone="error">{error || problem}</Note>}

			<SubSection title="Set up by hand">
				<Note>Add this to your agent’s MCP servers, then reconnect the agent.</Note>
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
							onClick={() =>
								void copy(config, 'MCP configuration copied.', 'Could not copy the configuration.')
							}
						>
							Copy MCP configuration
						</Action>
					</>
				)}
			</SubSection>
		</>
	);
}
