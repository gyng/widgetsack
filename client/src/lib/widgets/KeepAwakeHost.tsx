// Container (AGENTS.md §6) for the Keep awake widget: follows and changes the app's request, and puts the
// same switch in the tray menu.
import { useCallback, useEffect, useState } from 'react';
import { keepAwakeStatus, onAwakeChanged, setKeepAwake } from '../bridge/awake';
import { awakeText, KEEP_AWAKE_ITEM, type AwakeStatus } from '../core/awake';
import { disposalScope } from '../core/disposalScope';
import { useTrayItem } from '../tray/useTrayItem';
import { useTrayPicture } from '../tray/useTrayPicture';
import KeepAwake from './meters/KeepAwake';

type Props = {
	label?: string;
	minutes?: number;
	screen?: boolean;
	tray?: boolean;
	trayIcon?: boolean;
	iconOn?: string;
	iconOff?: string;
	color?: string;
	previewMode?: boolean;
};

export default function KeepAwakeHost({
	label,
	minutes = 0,
	screen = true,
	tray = true,
	trayIcon = false,
	iconOn = '',
	iconOff = '',
	color,
	previewMode = false
}: Props) {
	const [active, setActive] = useState(false);
	const [state, setState] = useState('Off');
	const show = useCallback((now: AwakeStatus) => {
		setActive(now.active);
		setState(awakeText(now, new Date()));
	}, []);
	const name = label?.trim() || 'Keep awake';

	useEffect(() => {
		const scope = disposalScope((err) => console.warn('keep awake cleanup failed', err));
		let current = true;
		let changed = false;
		const start = async () => {
			scope.add(
				await onAwakeChanged((now) => {
					changed = true;
					show(now);
				})
			);
			const now = await keepAwakeStatus();
			// A change that came in meanwhile is newer.
			if (current && !changed) show(now);
		};
		start().catch((err) => console.warn('keep awake status failed', err));
		return () => {
			current = false;
			scope.dispose();
		};
	}, [show]);

	const toggle = () => {
		setKeepAwake(!active, Math.max(0, Math.round(minutes)), screen).then(show, (err) => {
			console.warn('set_keep_awake failed', err);
			setState('Not available');
		});
	};
	const item = { id: KEEP_AWAKE_ITEM, label: name, checked: active };
	useTrayItem(tray && !previewMode ? item : null, toggle);
	const icon = useTrayPicture(active ? iconOn : iconOff);
	useTrayItem(trayIcon && !previewMode ? { ...item, icon } : null, toggle);

	return <KeepAwake label={name} on={active} state={state} color={color} onToggle={toggle} />;
}
