// What widgets have in the tray (on a Mac, the menu bar) now, with a switch to hide each. The rest is set
// up in the widget.
import { t } from '../core/i18n';
import { useEffect, useState } from 'react';
import { listTrayItems, onTrayChanged, showTrayItem } from '../bridge/trayItems';
import { KEEP_AWAKE_ITEM } from '../core/awake';
import { disposalScope } from '../core/disposalScope';
import type { ActiveTrayItem } from '../core/trayItems';
import { onMac } from '../keyNames';
import { Label, Note, Switch } from '../studio/kit';
import { Line, Lines } from './settingsRows';

const place = onMac ? t('menu bar') : t('tray');

function about({ id, label, icon }: ActiveTrayItem): string {
	const widget = id === KEEP_AWAKE_ITEM ? 'Keep awake' : 'Button';
	const where = icon ? 'own icon' : 'right-click menu';
	return widget === label ? where : `${widget}, ${where}`;
}

export default function ActiveTrayItems() {
	const [items, setItems] = useState<ActiveTrayItem[]>([]);
	const [error, setError] = useState('');
	const show = (item: ActiveTrayItem, shown: boolean) =>
		showTrayItem(item, shown).then(
			(now) => {
				setError('');
				setItems(now);
			},
			(err) => setError(String(err))
		);
	useEffect(() => {
		const scope = disposalScope((err) => console.warn('tray list cleanup failed', err));
		let told = false;
		const start = async () => {
			scope.add(
				await onTrayChanged((now) => {
					told = true;
					setItems(now);
				})
			);
			const now = await listTrayItems();
			// A change that came in meanwhile is newer.
			if (!told) setItems(now);
		};
		start().catch((err) => console.warn('tray list failed', err));
		return () => scope.dispose();
	}, []);
	return (
		<>
			<Label>Show in the {place}</Label>
			<Lines aria-label={`Show in the ${place}`}>
				<Line name="widgetsack" meta="main icon" />
				{items.map((item, i) => (
					<Line
						key={`${item.id} ${item.icon} ${i}`}
						name={item.label}
						meta={about(item)}
						end={
							<Switch
								aria-label={`Show ${item.label}, ${item.icon ? 'own icon' : 'right-click menu'}`}
								checked={item.shown}
								onChange={(e) => void show(item, e.currentTarget.checked)}
							/>
						}
					/>
				))}
			</Lines>
			{error && <Note tone="error">Not changed: {error}</Note>}
			<Note>
				Keep awake and Button widgets on your desktop can be here too. Turn that on in their
				settings.
			</Note>
		</>
	);
}
