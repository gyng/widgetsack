import { act, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ChatTurn } from '../../core/llm';
import AiChat from './AiChat';

const talk: ChatTurn[] = [
	{ id: 'q1', role: 'user', content: 'First?' },
	{ id: 'a1', role: 'assistant', content: '**Yes**\n\n# Why\n\n1. one\n\n- two\n\n```\ncode\n```' },
	{ id: 'q2', role: 'user', content: 'Second?' },
	{ id: 'a2', role: 'assistant', content: 'Half', error: 'lost' }
];
const actions = () => ({
	onInput: vi.fn(),
	onSend: vi.fn(),
	onStop: vi.fn(),
	onClear: vi.fn(),
	onEdit: vi.fn(),
	onRetry: vi.fn(),
	onCopy: vi.fn(async () => true)
});
type Extra = Partial<Parameters<typeof AiChat>[0]>;
function show(extra: Extra = {}) {
	const on = actions();
	const props = { label: 'AI', turns: talk, input: '', busy: false, ...on, ...extra };
	const view = render(<AiChat {...props} />);
	return { ...on, again: (more: Extra) => view.rerender(<AiChat {...props} {...more} />) };
}
const field = () => screen.getByRole('textbox', { name: 'Message' });
const press = (name: string, i = 0) => fireEvent.click(screen.getAllByRole('button', { name })[i]);
afterEach(() => vi.useRealTimers());

it('shows formatted replies, and what arrived before one broke off', () => {
	show();
	expect(screen.getByText('Yes').tagName).toBe('STRONG');
	expect(screen.getByText('code').closest('pre')).toBeTruthy();
	expect(screen.getAllByRole('listitem').map((li) => li.parentElement!.tagName)).toEqual([
		'OL',
		'UL'
	]);
	expect(screen.getByText('Half')).toBeInTheDocument();
	expect(screen.getByRole('alert')).toHaveTextContent('lost');
});

it('still says what to set up after a question was asked without a provider', () => {
	const error = 'AI provider not configured';
	show({ turns: [talk[0]!, { id: 'a1', role: 'assistant', content: '', error }] });
	expect(screen.getByRole('alert')).toHaveTextContent('Set up an AI provider');
});

it('sends with Enter, but not with Shift, a half typed word or a reply on its way', () => {
	const { onSend, again } = show({ input: ' Hi ' });
	fireEvent.keyDown(field(), { key: 'Enter', shiftKey: true });
	const composing = createEvent.keyDown(field(), { key: 'Enter' });
	Object.defineProperty(composing, 'isComposing', { value: true });
	fireEvent(field(), composing);
	expect(onSend).not.toHaveBeenCalled();
	fireEvent.keyDown(field(), { key: 'Enter' });
	expect(onSend).toHaveBeenCalledExactlyOnceWith('Hi');
	again({ input: 'More', busy: true });
	fireEvent.keyDown(field(), { key: 'Enter' });
	again({ input: '  ' });
	fireEvent.keyDown(field(), { key: 'Enter' });
	expect(onSend).toHaveBeenCalledOnce();
});

it('changes a question: from its button, or the last one with the up arrow', () => {
	const { onEdit, onStop, again } = show();
	press('Edit');
	expect(onEdit).toHaveBeenLastCalledWith('q1');
	expect(field()).toHaveFocus();
	fireEvent.keyDown(field(), { key: 'ArrowUp' });
	expect(onEdit).toHaveBeenLastCalledWith('q2');
	fireEvent.keyDown(field(), { key: 'Escape' });
	expect(onEdit).toHaveBeenCalledTimes(2);

	again({ editing: 'q2', input: 'Second?' });
	expect(document.querySelectorAll('[data-replaced]')).toHaveLength(1);
	fireEvent.keyDown(field(), { key: 'Escape' });
	press('Cancel the edit');
	expect(onEdit.mock.calls.slice(2)).toEqual([[null], [null]]);

	again({ busy: true });
	fireEvent.keyDown(field(), { key: 'Escape' });
	expect(onStop).toHaveBeenCalledOnce();
});

it('copies and says so for a moment, and asks the last question again', async () => {
	vi.useFakeTimers();
	const { onCopy, onRetry } = show();
	press('Copy', 1);
	await act(async () => undefined);
	expect(onCopy).toHaveBeenCalledWith(talk[1].content);
	expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
	act(() => vi.advanceTimersByTime(2000));
	expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull();
	press('Try again');
	expect(onRetry).toHaveBeenCalledWith('q2');
});

it('says when it waits, when nothing came and when a provider is missing', () => {
	const asked = talk[0];
	const reply = (streaming: boolean): ChatTurn[] => [
		asked,
		{ id: 'a', role: 'assistant', content: '', streaming }
	];
	const { again } = show({ turns: reply(true), busy: true });
	expect(screen.getByText('Thinking…')).toBeInTheDocument();
	expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
	again({ turns: reply(false) });
	expect(screen.getByText('No reply.')).toBeInTheDocument();
	again({ turns: [], unconfigured: true });
	expect(screen.getByText(/Set up an AI provider/)).toBeInTheDocument();
});

it('follows a reply until the reader scrolls up, and again from the button', () => {
	const { again } = show();
	const log = screen.getByRole('log');
	Object.defineProperties(log, {
		scrollHeight: { value: 1000, configurable: true },
		clientHeight: { value: 200 }
	});
	const scrollTo = vi.spyOn(log, 'scrollTo');
	const scrolled = (top: number) => {
		log.scrollTop = top;
		fireEvent.scroll(log);
	};
	again({ turns: [...talk, { id: 'q3', role: 'user', content: 'Third?' }] });
	expect(scrollTo).toHaveBeenLastCalledWith({ top: 1000, behavior: 'smooth' });
	// On the way down it is not at the end, yet still following.
	scrolled(500);
	scrolled(800);
	expect(screen.queryByRole('button', { name: 'Go to the latest message' })).toBeNull();

	scrolled(300);
	scrollTo.mockClear();
	again({ turns: [...talk] });
	expect(scrollTo).not.toHaveBeenCalled();
	press('Go to the latest message');
	expect(scrollTo).toHaveBeenLastCalledWith({ top: 1000, behavior: 'instant' });
	expect(screen.queryByRole('button', { name: 'Go to the latest message' })).toBeNull();
});
