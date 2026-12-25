export type { EditorState, Snap, Baseline } from '../../core/editorState';
import type { Rect } from '../../core/layout';
/** Studio monitor-switcher option (device name + logical size per monitor). */
export type MonitorOption = {
	key: string;
	label: string;
	name: string;
	friendly?: string;
	w: number;
	h: number;
	/** Where it is on the desk, in the system's own coordinates and size. */
	desk: Rect;
	/** Its top left corner, in physical pixels. */
	at: { x: number; y: number };
};
