// Container (AGENTS.md §6) for the Button widget: the same action from the tray menu, if it is wanted there.
import { normalizeMacro } from '../core/macro';
import { useTrayItem } from '../tray/useTrayItem';
import type { ControlEvent } from './meterProps';
import Button from './meters/Button';

type Props = {
	label?: string;
	actions?: unknown;
	tray?: boolean;
	previewMode?: boolean;
	widgetInstanceId?: string;
	onControl?: (e: ControlEvent) => void;
};

export default function ButtonHost({
	label = 'Tap',
	actions,
	tray = false,
	previewMode = false,
	widgetInstanceId = '',
	onControl
}: Props) {
	const macro = normalizeMacro(actions);
	useTrayItem(
		tray && !previewMode && macro.length > 0 ? { id: `button:${widgetInstanceId}`, label } : null,
		() => onControl?.({ domain: 'macro', service: 'run', data: { actions: macro } })
	);
	return <Button label={label} actions={actions} onControl={onControl} />;
}
