// Readings beside the Mac menu bar icon that only a window makes: what plays, and those of packages. The
// main overlay stays for them, even with its monitor empty, and sends the ones in use to the backend whenever they change.
import { menuBarLocalSensors, onMenuBarSensors, sendMenuBarReadings } from '../../bridge/menubar';
import { disposalScope } from '../../core/disposalScope';
import type { TelemetryHub } from '../../core/telemetry';

export function startMenuBarReadings(hub: TelemetryHub): () => void {
	const failed = (err: unknown) => console.warn('menu bar readings failed', err);
	const scope = disposalScope(failed);
	let subscriptions: (() => void)[] = [];
	let asked = 0;
	const drop = () => {
		for (const off of subscriptions) off();
		subscriptions = [];
	};
	const load = async () => {
		const mine = ++asked;
		const ids = await menuBarLocalSensors();
		if (mine !== asked) return;
		drop();
		let queued = false;
		const send = () => {
			queued = false;
			if (mine !== asked) return;
			const values: Record<string, number | string> = {};
			for (const id of ids) {
				const value = hub.sensor(id).getSnapshot().value;
				if (value?.kind === 'scalar' || value?.kind === 'text') values[id] = value.value;
			}
			if (Object.keys(values).length) sendMenuBarReadings(values).catch(failed);
		};
		// One track change updates several of them.
		const soon = () => {
			if (!queued) queueMicrotask(send);
			queued = true;
		};
		subscriptions = ids.map((id) => hub.sensor(id).subscribe(soon));
		send();
	};
	const reload = () => void load().catch(failed);
	onMenuBarSensors(reload).then(scope.add, failed);
	reload();
	return () => {
		asked = -1;
		drop();
		scope.dispose();
	};
}
