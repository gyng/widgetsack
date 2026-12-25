// Shares a widget's values as sensors while it is on the desktop (core/sharedSensors.ts).
import { useEffect, useState } from 'react';
import { shareWidgetSensors, sharesSensors } from '../bridge/sharedSensors';
import { sharedSamples, sharedSlug, type SharedValues } from '../core/sharedSensors';

const send = (owner: string, values: SharedValues) =>
	shareWidgetSensors(owner, values).catch((err) => console.warn('sharing a sensor failed', err));

/** `values` is null while there is nothing new, such as during a check: the last ones stay. */
export function useSharedSensor(name: unknown, values: SharedValues | null): void {
	const [owner] = useState(() => crypto.randomUUID());
	const slug = sharesSensors() ? sharedSlug(name) : '';
	// Compared as text: the widget makes a new object with every render.
	const now = JSON.stringify(values);
	useEffect(() => {
		// Gone or renamed.
		if (slug) return () => void send(owner, {});
	}, [slug, owner]);
	useEffect(() => {
		if (slug && now !== 'null') void send(owner, sharedSamples(slug, JSON.parse(now)));
	}, [slug, now, owner]);
}
