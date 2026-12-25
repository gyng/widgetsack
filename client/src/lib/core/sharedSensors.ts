// Values a widget shares as sensors under a name the user gives it: `widget.<name>` and, for more about
// it, `widget.<name>.<part>`. Checked again in widgetsack/src/app_sensors.rs.
import type { CommandResult } from './commandResult';
import { serviceHealthLevel, type ServiceHealthSnapshot } from './serviceHealth';
import type { ConfigField } from './widget';

/** Values by part; the main one has none (''). */
export type SharedValues = Record<string, number | string>;

/** The setting that turns it on. */
export const sharedNameField: ConfigField = {
	key: 'sensorName',
	label: 'sensor name',
	kind: 'text',
	group: 'Data',
	help: 'Shares the result as a sensor, for readings and the menu bar: "build" becomes widget.build. Use a–z and digits. Blank = not shared.'
};

/** Letters, digits and underscores, so that formulas can use it. */
export const sharedSlug = (name: unknown): string =>
	(typeof name === 'string' ? name : '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '_')
		.slice(0, 32)
		.replace(/^_+|_+$/g, '');

export function sharedSamples(name: unknown, values: SharedValues): SharedValues {
	const slug = sharedSlug(name);
	if (!slug) return {};
	return Object.fromEntries(
		Object.entries(values).map(([part, value]) => [`widget.${slug}${part && `.${part}`}`, value])
	);
}

/** What a command printed: a number when that is all it is, else its first line with text. */
export function commandValues(result: CommandResult | null, error: string): SharedValues | null {
	if (error) return { '': '', exit: -1 };
	if (!result) return null;
	const line = (result.stdout.split('\n').find((text) => text.trim()) ?? '').trim();
	const number = line === '' ? NaN : Number(line);
	return { '': Number.isFinite(number) ? number : line.slice(0, 200), exit: result.exitCode ?? -1 };
}

/** Nothing for a service that has not been checked yet: what was shared was another's. */
export function serviceValues(
	result: ServiceHealthSnapshot | null,
	slowMs: number,
	warnDays: number
): SharedValues {
	if (!result) return {};
	const { state, label } = serviceHealthLevel(result, slowMs, warnDays);
	return {
		'': label,
		up: state === 'down' ? 0 : 1,
		ms: result.latencyMs,
		...(result.certificateDays === null ? {} : { cert: result.certificateDays })
	};
}
