import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { actionHandlerFor } from '../plugin';
import { openTarget } from '../../bridge/open';
import { controlWidget } from './control';

vi.mock('../../bridge/open', () => ({ openTarget: vi.fn() }));
vi.mock('../plugin', () => ({ actionHandlerFor: vi.fn() }));

const handler = vi.fn();
const warn = vi.fn();
beforeEach(() => {
	vi.spyOn(console, 'warn').mockImplementation(warn);
	handler.mockReset().mockResolvedValue(undefined);
	warn.mockReset();
	vi.mocked(actionHandlerFor).mockImplementation((domain) => (domain === 'light' ? handler : null));
});
afterEach(() => void vi.restoreAllMocks());

const light = { id: 'w1', sensor: 'ha.light.desk', domain: 'light', service: 'toggle' };

it('gives the action to the plugin that claims its domain, with the sensor of the widget', async () => {
	await controlWidget({ ...light, data: { brightness: 5 } });
	expect(handler).toHaveBeenCalledWith(
		{ domain: 'light', service: 'toggle', data: { brightness: 5 } },
		{ sensor: 'ha.light.desk' }
	);
});

it('a failure, or a domain nobody claims, is only logged', async () => {
	handler.mockRejectedValue(new Error('offline'));
	await controlWidget(light);
	await controlWidget({ ...light, domain: 'nobody' });
	expect(warn).toHaveBeenCalledTimes(2);
});

it('runs every step of a macro, also after one that failed', async () => {
	handler.mockRejectedValueOnce(new Error('offline'));
	const step = { domain: 'light', service: 'turn_on' };
	await controlWidget({ ...light, domain: 'macro', data: { actions: [step, step] } });
	expect(handler).toHaveBeenCalledTimes(2);
	expect(warn).toHaveBeenCalledExactlyOnceWith('macro: 1/2 action(s) failed');
	await controlWidget({ ...light, domain: 'macro', data: { actions: [step] } });
	expect(warn).toHaveBeenCalledOnce();
});

it('opens what a button names, and only web pages for a link', async () => {
	const open = { id: 'w1', domain: 'open', data: { target: ' notepad ' } };
	await controlWidget({ ...open, service: 'target' });
	expect(openTarget).toHaveBeenLastCalledWith('notepad', false);
	await controlWidget({ ...open, service: 'link' });
	expect(openTarget).toHaveBeenLastCalledWith('notepad', true);
	await controlWidget({ id: 'w1', domain: 'open', service: 'target' });
	expect(openTarget).toHaveBeenLastCalledWith('', false);
});
