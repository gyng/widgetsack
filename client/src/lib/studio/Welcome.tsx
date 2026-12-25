// The first thing a new user sees: sets of widgets to start from, in the column where a widget's
// settings go. A pick shows on the canvas and the desktop at once; Save keeps it.
import { useEffect, useRef, useState } from 'react';
import { getEditHotkey } from '../appUpdate';
import { defaultEditHotkey } from '../core/editHotkey';
import { desktopWords } from '../core/platform';
import { makeSet, WELCOME_SETS, type WelcomeSet } from '../core/welcome';
import { anyAppKeys, onMac } from '../keyNames';
import LaunchAtLogin from '../widgets/LaunchAtLogin';
import { isWelcomed, markWelcomed } from '../widgets/canvas/firstRun';
import type { EditorOps } from '../widgets/canvas/useEditorModel';
import { Action, Actions, Head, Item, Label, Link, Note } from './kit';

/** Shows until the first save, or until it is skipped. */
export function useWelcome(
	isNew: boolean,
	saved: boolean,
	commitOp: EditorOps['commitOp'],
	ready: boolean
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
	const fitted = useRef(false);
	useEffect(() => {
		if (!open || !isNew || !ready || fitted.current) return;
		fitted.current = true;
		commitOp(() => ({ monitor: makeSet(WELCOME_SETS[0], onMac) }));
	}, [open, isNew, ready, commitOp]);
	const pick = (set: WelcomeSet) => {
		// The first set is there already. Later a second press brings one back after an undo.
		if (set === picked && !touched.current) return;
		touched.current = true;
		setPicked(set);
		commitOp(() => ({ monitor: makeSet(set, onMac), selectedId: null, selectedIds: [] }));
	};
	return { open: open && isNew, picked, pick, close };
}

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
				<Note>Pick widgets to start with. They show on your desktop straight away.</Note>
				<Label>Start with</Label>
				{WELCOME_SETS.map((set) => (
					<Item
						key={set.id}
						name={set.name}
						on={set === picked}
						aria-pressed={set === picked}
						onClick={() => pick(set)}
					/>
				))}
				<Note live>
					{/* Under the whole list, so it names the set it describes. */}
					{picked.name}: {picked.about}
				</Note>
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
