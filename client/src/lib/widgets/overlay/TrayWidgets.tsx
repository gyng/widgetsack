// The widgets that are only in the tray (Settings → Tray, or Menu bar on a Mac). They run here, out of
// sight, exactly like those on the desktop. Only the main overlay has them: it
// stays for them, hidden, when its monitor is empty.
import { useEffect, useState } from 'react';
import { getAppPrefs } from '../../appUpdate';
import { onTrayWidgets } from '../../bridge/trayItems';
import { disposalScope } from '../../core/disposalScope';
import type { TrayWidget } from '../../core/trayItems';
import ButtonHost from '../ButtonHost';
import KeepAwakeHost from '../KeepAwakeHost';
import { controlWidget } from '../stage/control';

export default function TrayWidgets() {
	const [widgets, setWidgets] = useState<TrayWidget[]>([]);
	useEffect(() => {
		const scope = disposalScope((err) => console.warn('tray widgets cleanup failed', err));
		let asked = 0;
		const load = async () => {
			const mine = ++asked;
			const { tray_widgets } = await getAppPrefs();
			if (mine === asked) setWidgets(tray_widgets);
		};
		onTrayWidgets(() => void load()).then(scope.add, (err) =>
			console.warn('tray widgets failed', err)
		);
		void load();
		return () => {
			asked = -1;
			scope.dispose();
		};
	}, []);
	return (
		<div hidden>
			{widgets.map(({ id, type, config }) =>
				type === 'keepawake' ? (
					<KeepAwakeHost key={id} {...config} />
				) : (
					<ButtonHost
						key={id}
						{...config}
						tray
						widgetInstanceId={id}
						onControl={(action) => void controlWidget({ id, ...action })}
					/>
				)
			)}
		</div>
	);
}
