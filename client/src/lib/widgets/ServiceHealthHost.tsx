import { useEffect, useState } from 'react';
import { errorText } from '../core/errorText';
import {
	checkServiceHealth,
	type ServiceHealth as Snapshot
} from './plugins/service-health-commands';
import ServiceHealth from './meters/ServiceHealth';
import { servicePollDelay } from '../core/serviceHealth';
import { serviceValues, sharedSlug } from '../core/sharedSensors';
import { sharesSensors } from '../bridge/sharedSensors';
import { useSharedSensor } from './useSharedSensor';
export default function ServiceHealthHost({
	url = '',
	label = 'Service health',
	interval = 60,
	slowMs = 1000,
	warnDays = 14,
	sensorName
}: {
	url?: unknown;
	label?: string;
	interval?: number;
	slowMs?: number;
	warnDays?: number;
	sensorName?: string;
}) {
	const [snapshot, setSnapshot] = useState<{ url: string; result: Snapshot } | null>(null);
	const [busy, setBusy] = useState(false);
	const endpoint = typeof url === 'string' ? url.trim() : '';
	const [target, setTarget] = useState(endpoint);
	if (target !== endpoint) {
		setTarget(endpoint);
		setSnapshot(null);
		setBusy(false);
	}
	const result = snapshot?.url === endpoint ? snapshot.result : null;
	useSharedSensor(sensorName, serviceValues(result, slowMs, warnDays));
	// Shared, it is also read where this page isn't seen: the menu bar, another monitor.
	const shared = sharesSensors() && sharedSlug(sensorName) !== '';
	useEffect(() => {
		let alive = true;
		let running = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const poll = async () => {
			if (!alive || running || !endpoint || (!shared && document.visibilityState === 'hidden'))
				return;
			running = true;
			setBusy(true);
			try {
				const result = await checkServiceHealth(endpoint);
				if (alive) setSnapshot({ url: endpoint, result });
			} catch (e) {
				if (alive)
					setSnapshot({
						url: endpoint,
						result: { status: null, latencyMs: 0, certificateDays: null, error: errorText(e) }
					});
			} finally {
				running = false;
				if (alive) {
					setBusy(false);
					timer = setTimeout(() => {
						void poll();
					}, servicePollDelay(interval));
				}
			}
		};
		const visible = () => {
			if (shared) return;
			clearTimeout(timer);
			if (document.visibilityState !== 'hidden') void poll();
		};
		void poll();
		document.addEventListener('visibilitychange', visible);
		return () => {
			alive = false;
			clearTimeout(timer);
			document.removeEventListener('visibilitychange', visible);
		};
	}, [endpoint, interval, shared]);
	return (
		<ServiceHealth
			result={result}
			url={endpoint}
			label={label}
			slowMs={slowMs}
			warnDays={warnDays}
			busy={busy}
		/>
	);
}
