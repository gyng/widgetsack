// AI chat wiring lives here; the meter receives only plain data and callbacks.
import { useState } from 'react';
import { useLlmChat } from '../llm/useLlmChat';
import { copyToClipboard } from '../overlay';
import AiChat from './meters/AiChat';
import { LLM_STATUS_SENSOR } from './plugins/llm-status';
import { useTelemetryHub } from './telemetryContext';
import { useSensor } from './useSensor';

export default function AiChatHost({ label = 'AI Chat' }: { label?: string }) {
	const { chat, send, cancel, reset } = useLlmChat();
	const status = useSensor(useTelemetryHub(), LLM_STATUS_SENSOR).value;
	const [input, setInput] = useState('');
	const [editing, setEditing] = useState<string | null>(null);
	const active = chat.turns.filter((t) => t.streaming);
	const stop = () => active.forEach((t) => cancel(t.id));
	const edit = (id: string | null) => {
		setEditing(id);
		setInput(chat.turns.find((t) => t.id === id)?.content ?? '');
	};
	return (
		<AiChat
			label={label}
			turns={chat.turns}
			input={input}
			busy={active.length > 0}
			editing={editing}
			unconfigured={status?.kind === 'text' && status.value === 'unconfigured'}
			onInput={setInput}
			onSend={(text) => {
				void send(text, editing ?? undefined);
				edit(null);
			}}
			onStop={stop}
			onClear={() => {
				reset();
				edit(null);
			}}
			onEdit={edit}
			onRetry={(id) => {
				const asked = chat.turns.find((t) => t.id === id)!;
				void send(asked.content, id);
			}}
			onCopy={copyToClipboard}
		/>
	);
}
