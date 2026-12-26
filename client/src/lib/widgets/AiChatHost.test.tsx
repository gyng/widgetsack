import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
const bridge = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: bridge.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: bridge.listen }));
import { createTelemetryHub, type TelemetryHub } from '../core/telemetry';
import AiChatHost from './AiChatHost';
import { TelemetryHubContext } from './telemetryContext';
import { resetChat, handleDelta } from '../../stores/llmStore';
let hub: TelemetryHub;
const show = (label?: string) =>
	render(
		<TelemetryHubContext.Provider value={hub}>
			<AiChatHost label={label} />
		</TelemetryHubContext.Provider>
	);
beforeEach(() => {
	hub = createTelemetryHub();
	vi.clearAllMocks();
	resetChat();
	bridge.listen.mockResolvedValue(vi.fn());
	bridge.invoke.mockResolvedValue(undefined);
});
it('sends a prompt, renders streamed replies, stops and clears the conversation', async () => {
	show();
	expect(screen.getByText('AI Chat')).toBeTruthy();
	expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
	fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), {
		target: { value: 'Hello' }
	});
	await act(async () => fireEvent.submit(screen.getByRole('form', { name: 'Ask AI' })));
	expect(screen.getByText('Hello')).toBeTruthy();
	const call = bridge.invoke.mock.calls.find(([cmd]) => cmd === 'llm_stream')!;
	expect(call).toBeTruthy();
	const id = call[1].requestId;
	act(() => handleDelta({ requestId: id, token: 'Hi there', done: false }));
	expect(screen.getByText('Hi there')).toBeTruthy();
	fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
	expect(bridge.invoke).toHaveBeenCalledWith('llm_cancel', { requestId: id });
	fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
	expect(screen.queryByText('Hi there')).toBeNull();
});
it('shows request errors and supports a custom title', async () => {
	bridge.invoke.mockRejectedValue('Configure an AI provider');
	show('Desk helper');
	expect(screen.getByText('Desk helper')).toBeTruthy();
	fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), { target: { value: 'Help' } });
	await act(async () => fireEvent.submit(screen.getByRole('form', { name: 'Ask AI' })));
	expect(screen.getByText('Configure an AI provider')).toBeTruthy();
});

it('ignores blank submissions and Enter while a reply is still streaming', async () => {
	show();
	const form = screen.getByRole('form', { name: 'Ask AI' });
	await act(async () => fireEvent.submit(form));
	expect(bridge.invoke).not.toHaveBeenCalled();
	fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), {
		target: { value: 'First' }
	});
	await act(async () => fireEvent.submit(form));
	fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), {
		target: { value: 'Second' }
	});
	await act(async () => fireEvent.submit(form));
	expect(bridge.invoke.mock.calls.filter(([cmd]) => cmd === 'llm_stream')).toHaveLength(1);
	expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Second');
});

it('asks a changed question in place of the old one, and the same one again', async () => {
	show();
	const field = screen.getByRole('textbox', { name: 'Message' });
	const enter = async (value?: string) => {
		if (value) fireEvent.change(field, { target: { value } });
		await act(async () => fireEvent.keyDown(field, { key: 'Enter' }));
		const id = bridge.invoke.mock.calls
			.filter(([cmd]) => cmd === 'llm_stream')
			.at(-1)![1].requestId;
		act(() => handleDelta({ requestId: id, token: 'Fine', done: true }));
	};
	const asked = () =>
		[...document.querySelectorAll('.chat-turn[data-role=user]')].map(
			(el) => el.lastChild!.textContent
		);
	await enter('One');
	await enter('Two');
	fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
	expect(field).toHaveValue('One');
	await enter('Uno');
	expect(asked()).toEqual(['Uno']);
	expect(field).toHaveValue('');
	await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Try again' })));
	expect(asked()).toEqual(['Uno']);
	expect(bridge.invoke.mock.calls.filter(([cmd]) => cmd === 'llm_stream')).toHaveLength(4);
});

it('says what to do before a provider is set up', () => {
	hub.ingest({ sensor: 'llm.status', ts_ms: 1, value: { kind: 'text', value: 'unconfigured' } });
	show();
	expect(screen.getByText(/Set up an AI provider/)).toBeTruthy();
});
