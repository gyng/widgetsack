// The first thing a new user sees: sets of widgets to start from, in the column where a widget's
// settings go. A pick shows on the canvas and the desktop at once; Save keeps it.
import { useEffect, useRef, useState } from 'react';
import { getEditHotkey } from '../appUpdate';
import { defaultEditHotkey } from '../core/editHotkey';
import type { MonitorLayout } from '../core/layoutTree';
import { desktopWords } from '../core/platform';
import { layoutPicture } from '../core/layoutPicture';
import { WELCOME_SETS, type WelcomeSet } from '../core/welcome';
import { anyAppKeys, onMac } from '../keyNames';
import LaunchAtLogin from '../widgets/LaunchAtLogin';
import { isWelcomed, markWelcomed } from '../widgets/canvas/firstRun';
import type { EditorOps } from '../widgets/canvas/useEditorModel';
import { Action, Actions, Head, Item, Label, LayoutPicture, Link, Note } from './kit';

/** Shows until the first save, or until it is skipped. */
export function useWelcome(
	isNew: boolean,
	saved: boolean,
	commitOp: EditorOps['commitOp'],
	/** Puts a layout there without that being an edit. Null until the monitor is known. */
	start: ((monitor: MonitorLayout) => void) | null,
	on: { key: string; bare: boolean }
) {
	const [open, setOpen] = useState(() => !isWelcomed());
	const touched = useRef(false);
	const [picked, setPicked] = useState(WELCOME_SETS[0]);
	const close = () => {
		markWelcomed();
		setOpen(false);
	};
	useEffect(() => {
		if (!saved) return;
		markWelcomed();
		setOpen(false);
	}, [saved]);
	// The first set is there already, but not in the cells of this monitor.
	// With nothing saved it is also gone after a look at another monitor.
	const home = useRef<string | null>(null);
	const { key, bare } = on;
	useEffect(() => {
		if (!open || saved || !isNew || !start) return;
		const set = picked.make();
		if (home.current !== null && !(home.current === key && bare && set.floating.length)) return;
		home.current = key;
		start(set);
	}, [open, saved, isNew, start, key, bare, picked]);
	const pick = (set: WelcomeSet) => {
		// The first set is there already. Later a second press brings one back after an undo.
		if (set === picked && !touched.current) return;
		touched.current = true;
		setPicked(set);
		commitOp(() => ({ monitor: set.make(), selectedId: null, selectedIds: [] }));
	};
	return { open: open && isNew, picked, pick, close };
}

const PICTURES = new Map(WELCOME_SETS.map((set) => [set, layoutPicture(set.make())]));

type Props = {
	welcome: ReturnType<typeof useWelcome>;
	onSave: () => void;
	onAgent: () => void;
};

export default function Welcome({ welcome, onSave, onAgent }: Props) {
	const { picked, pick, close } = welcome;
	const [hotkey, setHotkey] = useState(defaultEditHotkey(onMac));
	useEffect(() => {
		void getEditHotkey().then((status) => {
			if (status) setHotkey(status.active ? status.hotkey : '');
		});
	}, []);
	return (
		<aside className="st st-right" aria-label="Welcome">
			<Head title="Welcome" />
			<div className="st-scroll">
				<Note>
					Pick widgets to start with. They show on your desktop straight away. Weather and calendars
					are set up once, in Plugins.
				</Note>
				<Label>Start with</Label>
				{WELCOME_SETS.map((set) => (
					<Item
						key={set.id}
						name={set.name}
						help={set.about}
						picture={<LayoutPicture rects={PICTURES.get(set)!} />}
						on={set === picked}
						aria-pressed={set === picked}
						onClick={() => pick(set)}
					/>
				))}
				<Label>Later</Label>
				<LaunchAtLogin />
				<Note>
					Select a widget to change it.{' '}
					{hotkey && `${anyAppKeys(hotkey)} edits widgets right on the desktop. `}
					Reopen Studio from the {desktopWords(onMac).home} icon.
				</Note>
				<Link onClick={onAgent}>Let your AI agent build widgets</Link>
			</div>
			<Actions>
				<Action tone="primary" onClick={onSave}>
					Save and start
				</Action>
				<Action tone="quiet" onClick={close}>
					Skip
				</Action>
			</Actions>
		</aside>
	);
}
