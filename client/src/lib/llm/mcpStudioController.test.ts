import { expect, it, vi } from 'vitest';
import { createMcpStudioController } from './mcpStudioController';

const setup = () => {
	const ports = {
		claim: vi.fn().mockResolvedValue(true),
		reply: vi.fn().mockResolvedValue(undefined)
	};
	const tools = {
		call: vi.fn(
			async (
				_name: string,
				_args: unknown,
				_signal: AbortSignal,
				id: string
			): Promise<unknown> => ({
				revision: id
			})
		),
		forget: vi.fn()
	};
	return { ports, tools, controller: createMcpStudioController(ports, tools) };
};

it('releases a cancelled verification so a later tool can run before rendering finishes', async () => {
	const s = setup();
	let finish!: (value: unknown) => void;
	let started!: () => void;
	const ready = new Promise<void>((resolve) => {
		started = resolve;
	});
	s.tools.call.mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				finish = resolve;
				started();
			})
	);
	const verifying = s.controller.handle({ id: 'verify', name: 'studio_verify', args: {} });
	await ready;
	expect(s.tools.call).toHaveBeenCalledOnce();
	await s.controller.handle({ id: 'verify', name: 'studio_verify', args: {} });
	const cancelling = s.controller.handle({ id: 'verify', cancelled: true });
	const reading = s.controller.handle({ id: 'next', name: 'studio_read', args: {} });
	await reading;
	finish({ ok: true });
	await Promise.all([verifying, reading, cancelling]);
	// The implementation gets the request's signal, so cancelling stops its render wait too.
	const signal = s.tools.call.mock.calls[0][2] as AbortSignal;
	expect(signal.aborted).toBe(true);
	expect(s.ports.reply).not.toHaveBeenCalledWith('verify', expect.anything());
	expect(s.ports.reply).toHaveBeenCalledWith('next', expect.objectContaining({ revision: 'next' }));
});

it('does not run expired or disposed requests, including a claim already in flight', async () => {
	const s = setup();
	s.ports.claim.mockResolvedValueOnce(false);
	await s.controller.handle({ id: 'expired', name: 'studio_read', args: {} });
	expect(s.tools.call).not.toHaveBeenCalled();
	let finish!: (value: boolean) => void;
	s.ports.claim.mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				finish = resolve;
			})
	);
	const pending = s.controller.handle({ id: 'slow', name: 'studio_read', args: {} });
	await Promise.resolve();
	s.controller.dispose();
	finish(true);
	await pending;
	await s.controller.handle({ id: 'disposed', name: 'studio_read', args: {} });
	expect(s.tools.call).not.toHaveBeenCalled();
	expect(s.ports.reply).not.toHaveBeenCalled();
});

it('drops a verification reply after the controller is disposed', async () => {
	const s = setup();
	let finish!: (value: unknown) => void;
	let started!: () => void;
	const ready = new Promise<void>((resolve) => {
		started = resolve;
	});
	s.tools.call.mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				finish = resolve;
				started();
			})
	);
	const pending = s.controller.handle({ id: 'verify', name: 'studio_verify', args: {} });
	await ready;
	s.controller.dispose();
	finish({ ok: true });
	await pending;
	expect(s.ports.reply).not.toHaveBeenCalled();
});

it('skips a request cancelled while it waits behind another tool', async () => {
	const s = setup();
	let finish!: (value: unknown) => void;
	let started!: () => void;
	const ready = new Promise<void>((resolve) => {
		started = resolve;
	});
	s.tools.call.mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				finish = resolve;
				started();
			})
	);
	const verifying = s.controller.handle({ id: 'verify', name: 'studio_verify', args: {} });
	await ready;
	const queued = s.controller.handle({ id: 'queued', name: 'studio_read', args: {} });
	await s.controller.handle({ id: 'queued', cancelled: true });
	finish({ ok: true });
	await Promise.all([verifying, queued]);
	expect(s.ports.claim).not.toHaveBeenCalledWith('queued');
	expect(s.ports.reply).not.toHaveBeenCalledWith('queued', expect.anything());
	expect(s.ports.reply).toHaveBeenCalledWith('verify', { ok: true });
});

it('answers with the error of a failed tool and keeps the queue usable after a failed reply', async () => {
	const s = setup();
	s.tools.call.mockRejectedValueOnce(new Error('No such node')).mockRejectedValueOnce('odd');
	await s.controller.handle({ id: 'a', name: 'studio_apply', args: {} });
	expect(s.ports.reply).toHaveBeenLastCalledWith('a', { error: 'No such node' });
	await s.controller.handle({ id: 'b', name: 'studio_apply', args: {} });
	expect(s.ports.reply).toHaveBeenLastCalledWith('b', { error: 'odd' });
	s.ports.reply.mockRejectedValueOnce(new Error('Disconnected'));
	await expect(s.controller.handle({ id: 'c', name: 'studio_read', args: {} })).rejects.toThrow(
		'Disconnected'
	);
	await s.controller.handle({ id: 'd', name: 'studio_read', args: {} });
	expect(s.ports.reply).toHaveBeenLastCalledWith('d', { revision: 'd' });
});

it('forgets the revision of a request cancelled after it finished', async () => {
	const s = setup();
	await s.controller.handle({ id: 'read', name: 'studio_read', args: {} });
	await s.controller.handle({ id: 'read', cancelled: true });
	expect(s.tools.forget).toHaveBeenCalledWith('read');
});
