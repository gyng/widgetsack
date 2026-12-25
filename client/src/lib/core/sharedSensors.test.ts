import { expect, it } from 'vitest';
import { commandValues, serviceValues, sharedSamples, sharedSlug } from './sharedSensors';

it.each([
	['Home Assistant', 'home_assistant'],
	['  CI: build! ', 'ci_build'],
	['x'.repeat(40), 'x'.repeat(32)],
	['日本', ''],
	[undefined, '']
])('makes %j a name that formulas can use', (name, slug) => {
	expect(sharedSlug(name)).toBe(slug);
});

it('shares nothing without a name', () => {
	expect(sharedSamples('', { '': 1 })).toEqual({});
	expect(sharedSamples('CI', { '': 'ok', ms: 4 })).toEqual({
		'widget.ci': 'ok',
		'widget.ci.ms': 4
	});
});

it.each([
	['\n 42.5 \nrest', 0, { '': 42.5, exit: 0 }],
	['all good\nmore', 1, { '': 'all good', exit: 1 }],
	['', null, { '': '', exit: -1 }]
])('reads the output %j of a command', (stdout, exitCode, values) => {
	expect(commandValues({ stdout, stderr: '', exitCode, truncated: false }, '')).toEqual(values);
});

it('tells how a service is, with its certificate only when it has one', () => {
	const result = { status: 200, latencyMs: 12, certificateDays: 90, error: null };
	expect(serviceValues(result, 1000, 14)).toEqual({ '': 'up', up: 1, ms: 12, cert: 90 });
	const down = { status: null, latencyMs: 0, certificateDays: null, error: 'refused' };
	expect(serviceValues(down, 1000, 14)).toEqual({ '': 'down', up: 0, ms: 0 });
	expect(serviceValues(null, 1000, 14)).toEqual({});
	expect(commandValues(null, '')).toBeNull();
	expect(commandValues(null, 'timed out')).toEqual({ '': '', exit: -1 });
});
