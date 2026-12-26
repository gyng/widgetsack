// The AI Chat meter: questions in bubbles, replies as plain formatted text, one field to write in.
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { errorText } from '../../core/errorText';
import { type ChatTurn, chatRounds } from '../../core/llm';
import IconButton, { CopyButton, type OnCopy } from './IconButton';
import Markdown from './Markdown';
import SetupLink from './SetupLink';
import './ToolWidget.css';
import './AiChat.css';

type Props = {
	label: string;
	turns: ChatTurn[];
	input: string;
	busy: boolean;
	/** The question being changed. Sending replaces it and what follows. */
	editing?: string | null;
	/** No AI provider is set up yet. */
	unconfigured?: boolean;
	onInput: (value: string) => void;
	onSend: (text: string) => void;
	onStop: () => void;
	onClear: () => void;
	onEdit: (id: string | null) => void;
	/** Ask the question `id` again. */
	onRetry: (id: string) => void;
	onCopy: OnCopy;
};

/** Closer to the end than this still counts as reading along. */
const END_PX = 24;

/** What the backend answers without a provider (llm.rs). */
const NOT_SET_UP = 'AI provider not configured';

function Reply({ turn }: { turn: ChatTurn }) {
	const { content, streaming, error } = turn;
	return (
		<div className="chat-turn" data-role="assistant">
			<span className="chat-who">AI: </span>
			<Markdown>{content}</Markdown>
			{!content && streaming && <p className="chat-wait">Thinking…</p>}
			{!content && !streaming && !error && <p className="tool-hint">No reply.</p>}
			{error && (
				<p className="tool-error" role="alert">
					{error === NOT_SET_UP ? (
						<SetupLink plugin="ai-provider">Set up an AI provider</SetupLink>
					) : (
						errorText(error)
					)}
				</p>
			)}
		</div>
	);
}

/** The view of a conversation: it follows a reply until the reader scrolls up. */
function useFollow(turns: ChatTurn[]) {
	const log = useRef<HTMLDivElement>(null);
	const top = useRef(0);
	const [following, setFollowing] = useState(true);
	const count = turns.length;
	const shown = useRef(count);
	useEffect(() => {
		const el = log.current!;
		if (!following) return;
		// A new question glides to the top. Text that streams in must not lag behind.
		const glide = count > shown.current && !matchMedia('(prefers-reduced-motion: reduce)').matches;
		shown.current = count;
		el.scrollTo({ top: el.scrollHeight, behavior: glide ? 'smooth' : 'instant' });
	}, [turns, count, following]);
	const onScroll = () => {
		const el = log.current!;
		const up = el.scrollTop < top.current;
		top.current = el.scrollTop;
		if (el.scrollHeight - el.scrollTop - el.clientHeight < END_PX) setFollowing(true);
		else if (up) setFollowing(false);
	};
	return { log, onScroll, following, follow: () => setFollowing(true) };
}

export default function AiChat({
	label,
	turns,
	input,
	busy,
	editing = null,
	unconfigured = false,
	onInput,
	onSend,
	onStop,
	onClear,
	onEdit,
	onRetry,
	onCopy
}: Props) {
	const { log, onScroll, following, follow } = useFollow(turns);
	const field = useRef<HTMLTextAreaElement>(null);
	const rounds = chatRounds(turns);
	const edited = rounds.findIndex(([asked]) => asked.id === editing);
	const send = () => {
		field.current!.focus();
		if (!input.trim() || busy) return;
		follow();
		onSend(input.trim());
	};
	const edit = (id: string) => {
		field.current!.focus();
		onEdit(id);
	};
	const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
		// Enter also picks a word while Japanese, Korean or Chinese is being typed.
		if (e.nativeEvent.isComposing) return;
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			send();
		} else if (e.key === 'Escape' && (editing || busy)) {
			e.stopPropagation();
			if (editing) onEdit(null);
			else onStop();
		} else if (e.key === 'ArrowUp' && !input && !busy && rounds.length) {
			e.preventDefault();
			onEdit(rounds.at(-1)![0].id);
		}
	};

	return (
		<section className="np-tool-widget np-ai-chat" data-part="root">
			<header>
				<strong>{label}</strong>
				{turns.length > 0 && <IconButton label="New chat" icon="plus" onClick={onClear} />}
			</header>
			<div className="chat-view">
				<div
					className="tool-output"
					ref={log}
					role="log"
					aria-label="Conversation"
					aria-busy={busy}
					tabIndex={0}
					onScroll={onScroll}
				>
					{unconfigured && !rounds.length && (
						<p className="tool-hint">
							<SetupLink plugin="ai-provider">Set up an AI provider</SetupLink>
						</p>
					)}
					{rounds.map(([asked, ...replies], i) => {
						const text = replies.map((t) => t.content).join('\n\n');
						const going = replies.some((t) => t.streaming);
						return (
							<div
								className="chat-round"
								key={asked.id}
								data-replaced={(edited >= 0 && i >= edited) || undefined}
							>
								<div className="chat-asked">
									{!busy && (
										<div className="chat-actions">
											<CopyButton text={asked.content} onCopy={onCopy} />
											<IconButton label="Edit" icon="edit" onClick={() => edit(asked.id)} />
										</div>
									)}
									<div className="chat-turn" data-role="user">
										<span className="chat-who">You: </span>
										{asked.content}
									</div>
								</div>
								{replies.map((turn) => (
									<Reply key={turn.id} turn={turn} />
								))}
								{!going && (
									<div className="chat-actions">
										{text && <CopyButton text={text} onCopy={onCopy} />}
										{i === rounds.length - 1 && (
											<IconButton
												label="Try again"
												icon="refresh"
												onClick={() => {
													follow();
													onRetry(asked.id);
												}}
											/>
										)}
									</div>
								)}
							</div>
						);
					})}
				</div>
				{!following && (
					<div className="chat-latest">
						<IconButton label="Go to the latest message" icon="chevron" onClick={follow} />
					</div>
				)}
			</div>
			<form
				className="chat-input"
				aria-label="Ask AI"
				onSubmit={(e) => {
					e.preventDefault();
					send();
				}}
			>
				<textarea
					ref={field}
					rows={1}
					aria-label="Message"
					placeholder="Ask anything"
					value={input}
					onChange={(e) => onInput(e.currentTarget.value)}
					onKeyDown={onKeyDown}
				/>
				{editing && (
					<IconButton label="Cancel the edit" icon="close" onClick={() => onEdit(null)} />
				)}
				{busy ? (
					<IconButton label="Stop" icon="stop" onClick={onStop} />
				) : (
					<IconButton label="Send" icon="arrow-up" type="submit" disabled={!input.trim()} />
				)}
			</form>
		</section>
	);
}
