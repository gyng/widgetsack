import type { Library, MonitorLayout, Rect } from '../core/layoutTree';
import type { StudioVerification } from '../core/studioVerification';

/** The open editor, as an agent's edits are planned on it and checked against it. */
export type StudioSnapshot = {
	/** What is being edited: `monitor:<key>`, `widget:<name>` or `preview:<name>`. */
	target: string;
	/** The saved widget being edited, by id. */
	editing?: string;
	/** A widget or a group is open: nothing in it floats. */
	docksOnly?: boolean;
	editable: boolean;
	unsaved: boolean;
	/** The space widgets are laid out in. */
	area: Rect;
	/** Where everything was laid out, by id. */
	boxes: ReadonlyMap<string, Rect>;
	monitors: { key: string; label: string; current: boolean }[];
	monitor: MonitorLayout;
	library: Library | undefined;
};

export async function verifyStudioSnapshot(
	expected: StudioSnapshot,
	ports: {
		ready(signal?: AbortSignal): Promise<void>;
		read(): StudioSnapshot;
		measure(current: StudioSnapshot): StudioVerification;
	},
	signal?: AbortSignal
): Promise<StudioVerification> {
	await ports.ready(signal);
	if (signal?.aborted) throw new Error('Verification was cancelled.');
	const current = ports.read();
	if (
		(['monitor', 'target', 'library', 'area'] as const).some(
			(key) => expected[key] !== current[key]
		)
	)
		throw new Error('The editor changed during verification. Read it again.');
	return ports.measure(current);
}
