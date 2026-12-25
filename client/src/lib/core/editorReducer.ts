import { desktopMonitor, editedLibrary, panelRootId, wrapPart } from './editorMode';
import {
	container,
	emptyMonitorLayout,
	isContainer,
	isGroup,
	isLeaf,
	type Container,
	type LayoutNode,
	type Library,
	type MonitorLayout,
	type WidgetDef
} from './layoutTree';
import type { Rect } from './layout';
import { findNode } from './layoutEdit';
import { settlePairs } from './pairs';
import { nodeName } from './nodeName';
import { clampTreeSpacing } from './spacingGuard';
import type { Baseline, EditorState, Snap } from './editorState';
import { followSaved, openAnother, themeOf, type Monitors } from './monitors';
export type Patch = Partial<EditorState>;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

// --- snapshot / history helpers (operate on a state slice) ----------------------------------

/** Same-key commits closer together than this fold into one undo step (a typing / key-repeat burst). */
export const COALESCE_MS = 600;

function snap(s: EditorState): Snap {
	return {
		monitor: s.monitor,
		library: s.library,
		monitorKey: s.monitorKey,
		others: s.others,
		tokenOverrides: s.tokenOverrides,
		selectedTheme: s.selectedTheme,
		themeLock: s.themeLock,
		globalTheme: s.globalTheme
	};
}

// Reference/value equality over every snapshot field (the ops return new objects on change).
function sameSnap(s: EditorState, t: Snap): boolean {
	return (
		s.monitor === t.monitor &&
		s.library === t.library &&
		s.monitorKey === t.monitorKey &&
		s.others === t.others &&
		s.tokenOverrides === t.tokenOverrides &&
		s.selectedTheme === t.selectedTheme &&
		s.themeLock === t.themeLock &&
		s.globalTheme === t.globalTheme
	);
}

// What a step takes away cannot stay selected.
function keepSelectable(s: EditorState): EditorState {
	const { root, floating } = s.monitor;
	const here = (id: string) => !!findNode(root, id) || floating.some((l) => l.id === id);
	const selectedIds = s.selectedIds.filter(here);
	const selectedId = s.selectedId && here(s.selectedId) ? s.selectedId : (selectedIds[0] ?? null);
	return { ...s, selectedIds, selectedId, lastPrimary: selectedId };
}

/** What was saved, seen from the monitor that is open or is about to be. */
function savedAt({ savedBaseline: saved, monitorKey: from }: EditorState, to = from) {
	if (!saved || from === undefined || to === undefined || from === to) return saved;
	return { ...saved, ...openAnother(saved, from, to, saved) };
}

// Restore a snapshot's fields onto the state (undo/redo).
function applySnap(s: EditorState, t: Snap): EditorState {
	return keepSelectable({
		...s,
		savedBaseline: savedAt(s, t.monitorKey),
		monitor: t.monitor,
		library: t.library,
		monitorKey: t.monitorKey,
		others: t.others,
		tokenOverrides: t.tokenOverrides,
		selectedTheme: t.selectedTheme,
		themeLock: t.themeLock,
		globalTheme: t.globalTheme
	});
}

// Re-baseline history to the current layout (no undo entries across this point).
function resetHistoryPatch(next: EditorState): Patch {
	return {
		undoStack: [],
		redoStack: [],
		lastSnap: snap(next),
		historyReady: true,
		lastCommit: null
	};
}

// The commit point. If anything in the snapshot changed since the last one, push the previous
// snapshot for undo and clear the redo branch, then advance lastSnap. A no-op when nothing changed.
// COALESCING: a commit carrying the same `coalesceKey` as the previous commit, within COALESCE_MS,
// is folded into that undo step — the stack's top entry (the state before the burst began) stays
// put and only lastSnap advances, so one Ctrl+Z undoes the whole typed word / held-arrow run.
function recordHistory(next: EditorState, coalesceKey?: string, at = 0): Patch {
	if (!next.historyReady) return {};
	if (next.lastSnap && sameSnap(next, next.lastSnap)) return {};
	const lastCommit = coalesceKey ? { key: coalesceKey, at } : null;
	const prev = next.lastCommit;
	if (coalesceKey && prev && prev.key === coalesceKey && at - prev.at < COALESCE_MS) {
		return { redoStack: [], lastSnap: snap(next), lastCommit };
	}
	return {
		undoStack: [...next.undoStack, next.lastSnap ?? snap(next)].slice(-100),
		redoStack: [],
		lastSnap: snap(next),
		lastCommit
	};
}

function setBaselinePatch(s: EditorState, current: EditorState = s): Patch {
	const library = editedLibrary(s);
	const saved = desktopMonitor(s);
	// Closing a group while its save runs puts the same parts back a second time: that is saved too.
	const closed = s.mode.kind === 'panel' && current.mode.kind === 'layout';
	const desktop =
		closed && JSON.stringify(current.monitor) === JSON.stringify(saved) ? current.monitor : saved;
	const savedBaseline: Baseline = {
		monitor: desktop,
		others: s.others,
		library,
		theme: s.selectedTheme,
		themeLock: s.themeLock,
		/* v8 ignore next -- globalTheme is initialized for unlocked editor states; fallback is migration hardening. */
		globalTheme: s.themeLock ? s.selectedTheme : (s.globalTheme ?? ''),
		tokens: s.tokenOverrides
	};
	return {
		// Another monitor may have been opened while the save ran.
		savedBaseline: savedAt({ ...s, savedBaseline }, current.monitorKey),
		// A completed Save advances the saved snapshot without undoing newer mode transitions or edits.
		...(current.library === s.library ? { library } : {}),
		...(s.mode.kind === 'definition' && current.mode === s.mode
			? { mode: { ...s.mode, baseline: s.monitor } }
			: {}),
		// The save may have changed what the open group remembers of the desktop: keep that.
		...(s.mode.kind === 'panel' &&
		current.mode.kind === 'panel' &&
		current.mode.baseline === s.mode.baseline
			? { mode: { ...current.mode, baseline: s.monitor, desktop } }
			: {})
	};
}

// =============================================================================================
// The reducer. Mutating ops dispatch `{ type: 'op', run, commit }` where `run(state)` returns a
// patch; commit runs recordHistory + bumps saveSeq (the persistence chokepoint). Dedicated
// actions cover selection, undo/redo, def-edit, history reset, baseline, and load — grouped into
// the sub-reducers below by concern.
// =============================================================================================

export type Action =
	| {
			type: 'op';
			run: (s: EditorState) => Patch;
			commit: boolean;
			coalesceKey?: string; // fold same-key commits within COALESCE_MS into one undo step
			at?: number; // the commit's wall-clock time (ms) — supplied by the dispatcher, for coalescing
	  }
	| { type: 'undo' }
	| { type: 'redo' }
	| { type: 'select'; id: string }
	| { type: 'selectClick'; id: string; additive?: boolean } // a plain click: collapses any marquee selection
	| { type: 'setSelectedIds'; ids: string[]; primary: string | null }
	| { type: 'enterDefEdit'; defId: string }
	| { type: 'newWidget'; id: string; name: string } // item 4: create an empty def + floating instance, then enter def-edit
	| { type: 'cloneDef'; defId: string; id: string } // duplicate a widget def + enter def-edit on the copy
	| { type: 'newFromTemplate'; definition: WidgetDef | null } // a new widget def seeded from a template
	| { type: 'previewTemplate'; definition: WidgetDef | null } // read-only preview (NOT cloned into the library)
	| { type: 'endPreview' } // leave a template preview, discarding it
	| { type: 'clonePreview' } // promote the previewed template into the library + keep editing it
	// Open a group of the desktop to edit its parts, with one of them selected.
	| { type: 'openPanel'; id: string; rect: Rect; part?: string }
	| { type: 'endDefEdit' } // close whatever is open, keeping its edits
	| { type: 'resetHistory' }
	| { type: 'setBaseline'; snapshot?: EditorState }
	| { type: 'load'; patch: Patch } // bulk set after reloadLayout (then resetHistory + setBaseline)
	| { type: 'setTheme'; name: string } // mirror selectedTheme (applyTheme is a side-effect)
	| { type: 'replaceMonitor'; monitor: MonitorLayout } // raw set
	| { type: 'switchMonitor'; key: string } // open another monitor; the draft keeps this one's edits
	| { type: 'followSaved'; monitors: Monitors } // another window saved: take what is unchanged here
	| { type: 'revertToBaseline' } // Cancel: restore the saved baseline
	| { type: 'patch'; patch: Patch }; // a plain non-committing patch (selectedIds, etc.)

function commitPatch(next: EditorState, coalesceKey?: string, at?: number): Patch {
	// next is the post-edit state; record undo then advance saveSeq so the persistence effect fires.
	const hist = recordHistory(next, coalesceKey, at);
	return { ...hist, saveSeq: next.saveSeq + 1 };
}

// Port of Svelte's `$: syncSelectionPrimary(selectedId)` reactive: when an op changes selectedId
// without itself setting the multi-select set, collapse selectedIds to just the new primary (so a
// single-target op clears any marquee selection). If the patch SET selectedIds (marquee / template /
// group move / multi-delete), the set is authoritative and we only advance lastPrimary.
function syncPrimary(next: EditorState, patchSetSelectedIds: boolean): EditorState {
	if (next.selectedId === next.lastPrimary) return next;
	const lastPrimary = next.selectedId;
	if (patchSetSelectedIds) return { ...next, lastPrimary };
	return { ...next, lastPrimary, selectedIds: next.selectedId ? [next.selectedId] : [] };
}

// --- selection sub-reducer -------------------------------------------------------------------

// The sticky add target (the container the last palette add went into) survives selecting anything
// INSIDE it (the new widget, a sibling, a nested container) and drops as soon as the user selects
// something outside it — a floating widget, another branch of the tree, or nothing at all.
function clearAddTargetIfOutside(next: EditorState): EditorState {
	if (!next.addTarget) return next;
	const target = findNode(next.monitor.root, next.addTarget);
	const inside = !!(next.selectedId && target && findNode(target, next.selectedId));
	return inside ? next : { ...next, addTarget: null };
}

type SelectionAction = Extract<Action, { type: 'select' | 'selectClick' | 'setSelectedIds' }>;

function reduceSelection(state: EditorState, action: SelectionAction): EditorState {
	switch (action.type) {
		case 'select':
			// A bare select (Outline/Inspector/menu) sets selectedId only → collapse the marquee.
			return clearAddTargetIfOutside(syncPrimary({ ...state, selectedId: action.id }, false));
		case 'selectClick':
			if (action.additive) {
				const ids = state.selectedIds.includes(action.id)
					? state.selectedIds.filter((id) => id !== action.id)
					: [...state.selectedIds, action.id];
				const primary = ids.includes(action.id) ? action.id : (ids.at(-1) ?? null);
				return clearAddTargetIfOutside({
					...state,
					selectedIds: ids,
					selectedId: primary,
					lastPrimary: primary
				});
			}
			// A plain canvas click: set both + mark synced so syncPrimary is a no-op.
			return clearAddTargetIfOutside({
				...state,
				selectedId: action.id,
				selectedIds: [action.id],
				lastPrimary: action.id
			});
		case 'setSelectedIds':
			// Authoritative multi-select (marquee): set the set + primary, mark synced.
			return clearAddTargetIfOutside({
				...state,
				selectedIds: action.ids,
				selectedId: action.primary,
				lastPrimary: action.primary
			});
	}
}

// --- history sub-reducer (undo/redo/reset/baseline) -------------------------------------------

type HistoryAction = Extract<Action, { type: 'undo' | 'redo' | 'resetHistory' | 'setBaseline' }>;

function reduceHistory(state: EditorState, action: HistoryAction): EditorState {
	switch (action.type) {
		case 'undo': {
			if (!state.undoStack.length) return state;
			const redoStack = [...state.redoStack, snap(state)];
			const prev = state.undoStack[state.undoStack.length - 1];
			const undoStack = state.undoStack.slice(0, -1);
			// Revert every snapshot field; lastSnap=prev so the commit records nothing; then commit
			// (save). lastCommit resets so the next same-key edit can't fold into the undone burst.
			let next: EditorState = {
				...applySnap(state, prev),
				undoStack,
				redoStack,
				lastSnap: prev,
				lastCommit: null
			};
			next = { ...next, ...commitPatch(next) };
			return next;
		}
		case 'redo': {
			if (!state.redoStack.length) return state;
			const undoStack = [...state.undoStack, snap(state)];
			const next0 = state.redoStack[state.redoStack.length - 1];
			const redoStack = state.redoStack.slice(0, -1);
			let next: EditorState = {
				...applySnap(state, next0),
				undoStack,
				redoStack,
				lastSnap: next0,
				lastCommit: null
			};
			next = { ...next, ...commitPatch(next) };
			return next;
		}
		case 'resetHistory':
			return { ...state, ...resetHistoryPatch(state) };
		case 'setBaseline':
			// A save is an undo boundary: the next same-key edit must not fold into the burst before it,
			// or one Ctrl+Z would jump past the saved state.
			return { ...state, ...setBaselinePatch(action.snapshot ?? state, state), lastCommit: null };
	}
}

// --- def-edit sub-reducer (the widget designer mode switches) ----------------------------------

// The scoped monitor for designing/previewing `def`: a clone of its child as the root, with any
// pad/gap too big for the def's canvas self-healed (see spacingGuard.clampTreeSpacing).
function scopedMonitor(child: LayoutNode, rootId: string, size: WidgetDef['size']): MonitorLayout {
	const rawRoot: Container = isContainer(child) ? clone(child) : wrapPart(rootId, clone(child));
	return { root: clampTreeSpacing(rawRoot, size) as Container, floating: [] };
}
const scopedMonitorFromDef = (def: WidgetDef): MonitorLayout =>
	scopedMonitor(def.child, `${def.id}__root`, def.size);

// Add a freshly-built def to the library, then enter the def editor scoped to it. Shared by
// newWidget / cloneDef / newFromTemplate. Does NOT drop an instance onto the live monitor —
// designing a widget shouldn't place it on the layout; the whole library is persisted regardless
// (usePersistence writes every def), and the user instantiates it via the Inspector library
// palette. Assumes the caller already refused re-entry while another def is open (would orphan
// the retained desktop).
function enterNewDef(state: EditorState, def: WidgetDef): EditorState {
	const library: Library = {
		version: state.library?.version ?? 1,
		defs: [...(state.library?.defs ?? []), def]
	};
	const scopedMonitor = scopedMonitorFromDef(def);
	const next: EditorState = {
		...state,
		library,
		mode: { kind: 'definition', defId: def.id, desktop: state.monitor, baseline: scopedMonitor },
		monitor: scopedMonitor,
		selectedId: null
	};
	return syncPrimary({ ...next, ...resetHistoryPatch(next) }, false);
}

type DefEditAction = Extract<
	Action,
	{
		type:
			| 'newWidget'
			| 'cloneDef'
			| 'newFromTemplate'
			| 'previewTemplate'
			| 'endPreview'
			| 'clonePreview'
			| 'enterDefEdit'
			| 'openPanel'
			| 'endDefEdit';
	}
>;

function reduceDefEdit(state: EditorState, action: DefEditAction): EditorState {
	switch (action.type) {
		case 'newWidget': {
			// Refuse to start a new def while already editing one (would orphan the retained desktop). The UI
			// folds the open def (endDefEdit) before starting a new one.
			if (state.mode.kind !== 'layout') return state;
			const defId = action.id;
			const taken = new Set(state.library?.defs.map((d) => d.name));
			let name = action.name;
			for (let n = 2; taken.has(name); n++) name = `${action.name} ${n}`;
			const def: WidgetDef = {
				id: defId,
				name,
				size: { w: 200, h: 120 },
				child: container(`${defId}__root`, 'col', [], { align: 'stretch' })
			};
			return enterNewDef(state, def);
		}
		case 'cloneDef': {
			if (state.mode.kind !== 'layout') return state;
			const src = state.library?.defs.find((d) => d.id === action.defId);
			if (!src) return state;
			const defId = action.id;
			const def: WidgetDef = {
				id: defId,
				name: `${src.name}-copy`,
				size: { ...src.size },
				child: clone(src.child),
				...(src.css ? { css: src.css } : {}),
				...(src.params ? { params: src.params.map((p) => ({ ...p })) } : {})
			};
			return enterNewDef(state, def);
		}
		case 'newFromTemplate': {
			if (state.mode.kind !== 'layout') return state;
			const def = action.definition;
			return def ? enterNewDef(state, def) : state;
		}
		case 'previewTemplate': {
			// Read-only preview: scope to the template like a def edit, but DON'T add it to the library
			// (it lives in the preview mode). The Clone button promotes it; Close discards it.
			if (state.mode.kind !== 'layout') return state; // the UI folds any open def/preview first
			const def = action.definition;
			if (!def) return state;
			const next: EditorState = {
				...state,
				mode: { kind: 'preview', definition: def, desktop: state.monitor },
				monitor: scopedMonitorFromDef(def),
				selectedId: null
			};
			return syncPrimary({ ...next, ...resetHistoryPatch(next) }, false);
		}
		case 'endPreview': {
			if (state.mode.kind !== 'preview') return state;
			const next: EditorState = {
				...state,
				monitor: state.mode.desktop,
				mode: { kind: 'layout' },
				selectedId: null
			};
			return syncPrimary({ ...next, ...resetHistoryPatch(next) }, false);
		}
		case 'clonePreview': {
			// Promote the previewed template into the library and keep editing it (now unlocked).
			if (state.mode.kind !== 'preview') return state;
			const def = state.mode.definition;
			const library: Library = {
				version: state.library?.version ?? 1,
				defs: [...(state.library?.defs ?? []), def]
			};
			const next: EditorState = {
				...state,
				library,
				mode: {
					kind: 'definition',
					defId: def.id,
					desktop: state.mode.desktop,
					baseline: state.monitor
				} // a real def-edit baseline from here on
			};
			// Persist the new library def, but start history here (like enterNewDef): an undo step back
			// to the library without it would leave the editor designing a def that no longer exists.
			return { ...next, ...resetHistoryPatch(next), saveSeq: next.saveSeq + 1 };
		}
		case 'enterDefEdit': {
			if (state.mode.kind === 'panel')
				return reduceDefEdit(reduceDefEdit(state, { type: 'endDefEdit' }), action);
			// Never re-enter while already designing — a nested enter would overwrite the retained desktop with
			// the scoped tree and lose the real monitor layout (the UI folds the open def first).
			if (state.mode.kind !== 'layout') return state;
			const def = state.library?.defs.find((d) => d.id === action.defId);
			if (!def) return state;
			// scopedMonitorFromDef self-heals oversized pad/gap for this widget's canvas — so opening a
			// def whose root was over-padded (e.g. copied from a full-monitor root) shows usable panes.
			const scopedMonitor = scopedMonitorFromDef(def);
			const next: EditorState = {
				...state,
				mode: {
					kind: 'definition',
					defId: action.defId,
					desktop: state.monitor,
					baseline: scopedMonitor
				},
				monitor: scopedMonitor,
				selectedId: null
			};
			return syncPrimary({ ...next, ...resetHistoryPatch(next) }, false);
		}
		case 'openPanel': {
			if (state.mode.kind !== 'layout') return state;
			const { monitor, undoStack, redoStack, lastSnap } = state;
			const { id, rect, part } = action;
			const found = monitor.floating.find((l) => l.id === id) ?? findNode(monitor.root, id);
			if (!found || !isLeaf(found) || !isGroup(found.unit)) return state;
			const inside = scopedMonitor(found.unit.child, panelRootId(id), rect);
			const history = { undoStack, redoStack, lastSnap };
			const next: EditorState = {
				...state,
				mode: {
					kind: 'panel',
					id,
					name: nodeName(found),
					rect,
					desktop: monitor,
					baseline: inside,
					history
				},
				monitor: inside,
				selectedId: part && findNode(inside.root, part) ? part : null
			};
			return syncPrimary({ ...next, ...resetHistoryPatch(next) }, false);
		}
		case 'endDefEdit': {
			if (state.mode.kind === 'layout') return state;
			if (state.mode.kind === 'panel') {
				// All that was done inside is one more step on the desktop.
				const closed: EditorState = {
					...state,
					...state.mode.history,
					monitor: desktopMonitor(state),
					mode: { kind: 'layout' },
					selectedId: state.mode.id
				};
				const next = syncPrimary(closed, false);
				return { ...next, ...commitPatch(next) };
			}
			const library = editedLibrary(state);
			let next: EditorState = {
				...state,
				library,
				monitor: state.mode.desktop,
				mode: { kind: 'layout' },
				selectedId: null
			};
			next = syncPrimary({ ...next, ...resetHistoryPatch(next) }, false);
			next = { ...next, ...commitPatch(next) }; // saveLayout()
			return next;
		}
	}
}

// --- load / persistence-adjacent sub-reducer ---------------------------------------------------

type LoadAction = Extract<
	Action,
	{
		type:
			| 'load'
			| 'setTheme'
			| 'replaceMonitor'
			| 'revertToBaseline'
			| 'switchMonitor'
			| 'followSaved';
	}
>;

function reduceLoad(state: EditorState, action: LoadAction): EditorState {
	switch (action.type) {
		case 'load':
			return { ...state, ...action.patch };
		case 'setTheme':
			return { ...state, selectedTheme: action.name };
		case 'replaceMonitor':
			return { ...state, monitor: action.monitor };
		case 'revertToBaseline': {
			if (!state.savedBaseline) return state;
			const b = state.savedBaseline;
			return {
				...state,
				monitor: b.monitor,
				mode: { kind: 'layout' },
				library: b.library,
				selectedTheme: b.theme,
				themeLock: b.themeLock,
				globalTheme: b.globalTheme,
				tokenOverrides: b.tokens,
				others: b.others
			};
		}
		case 'followSaved': {
			const { savedBaseline: saved, others, monitorKey, mode, selectedTheme } = state;
			if (!saved?.others || !others || monitorKey === undefined) return state;
			// The open one too, unless it was given another theme. While one of its groups is open, it is
			// this editor's: planLayoutSave writes it.
			const free = mode.kind !== 'panel' && (state.themeLock || selectedTheme === saved.theme);
			const desktop = desktopMonitor(state);
			const { layout, set } = followSaved(
				{ ...others, [monitorKey]: desktop },
				{ ...saved.others, [monitorKey]: free ? saved.monitor : emptyMonitorLayout() },
				free ? action.monitors : { ...action.monitors, [monitorKey]: emptyMonitorLayout() }
			);
			const monitor = layout(saved.monitor);
			const moved = monitor !== saved.monitor && !saved.themeLock;
			const theme = moved ? themeOf(monitor, saved.globalTheme) : saved.theme;
			const step = <T extends Snap>(t: T): T => {
				const now = layout(t.monitor);
				let shown = t.selectedTheme;
				if (!t.themeLock && now !== t.monitor) shown = themeOf(now, t.globalTheme);
				// A definition is open: the desktop is behind it.
				else if (t.monitorKey === monitorKey && shown === saved.theme) shown = theme;
				return { ...t, monitor: now, others: t.others && set(t.others), selectedTheme: shown };
			};
			const steps = (t: Pick<EditorState, 'undoStack' | 'redoStack' | 'lastSnap'>) => ({
				lastSnap: t.lastSnap && step(t.lastSnap),
				undoStack: t.undoStack.map(step),
				redoStack: t.redoStack.map(step)
			});
			return keepSelectable({
				...step(state),
				...steps(state),
				savedBaseline: { ...saved, monitor, theme, others: set(saved.others) },
				mode:
					mode.kind === 'layout'
						? mode
						: mode.kind === 'panel'
							? { ...mode, history: steps(mode.history) }
							: { ...mode, desktop: layout(mode.desktop) }
			});
		}
		case 'switchMonitor': {
			const { monitorKey: from, savedBaseline: saved } = state;
			const { key } = action;
			// What is open belongs to its own monitor.
			if (from === undefined || from === key || state.mode.kind !== 'layout') return state;
			const bare = emptyMonitorLayout();
			const { theme, ...open } = openAnother(
				{ ...state, theme: state.selectedTheme },
				from,
				key,
				state,
				bare
			);
			let savedBaseline = saved && { ...saved, ...openAnother(saved, from, key, saved, bare) };
			// Unchanged on the way there, so unchanged on the way back.
			if (savedBaseline && saved!.monitor === state.monitor && saved!.theme === state.selectedTheme)
				savedBaseline = {
					...savedBaseline,
					others: { ...savedBaseline.others, [from]: open.others[from] }
				};
			const next: EditorState = {
				...state,
				...open,
				monitorKey: key,
				selectedTheme: theme,
				savedBaseline,
				selectedId: null,
				selectedIds: [],
				lastPrimary: null,
				justAdded: null
			};
			// Looking at another monitor is not a step to undo.
			return { ...next, lastSnap: snap(next), lastCommit: null };
		}
	}
}

// A sticky add target whose container is gone (removed, undone, the monitor switched / reloaded, a
// def edit swapped the tree) is dropped — a later add must not resolve against a stale id.
function normalizeAddTarget(next: EditorState): EditorState {
	if (!next.addTarget || findNode(next.monitor.root, next.addTarget)) return next;
	return { ...next, addTarget: null };
}

export function editorReducer(state: EditorState, action: Action): EditorState {
	return normalizeAddTarget(reduce(state, action));
}

// A definition's canvas has no floating layer — editedLibrary persists only the scoped root — so a
// leaf an op adds to it (palette add/drop) docks at the end of the root, and floating an existing
// flow leaf off the definition's flow is refused.
function dockScopedFloating(prev: EditorState, next: EditorState): EditorState {
	if (next.mode.kind === 'layout' || !next.monitor.floating.length) return next;
	const { root, floating } = next.monitor;
	if (floating.some((l) => findNode(prev.monitor.root, l.id))) {
		return { ...next, monitor: prev.monitor };
	}
	return {
		...next,
		monitor: {
			...next.monitor,
			root: { ...root, children: [...root.children, ...floating] },
			floating: []
		}
	};
}

function reduce(state: EditorState, action: Action): EditorState {
	switch (action.type) {
		case 'op': {
			const patch = action.run(state);
			const setSelectedIds = 'selectedIds' in patch;
			let next = dockScopedFloating(state, { ...state, ...patch });
			next = syncPrimary(next, setSelectedIds); // collapse the marquee unless the op set the set
			const monitor = action.commit
				? settlePairs((state.lastSnap ?? state).monitor, next.monitor)
				: next.monitor;
			if (monitor !== next.monitor) next = keepSelectable({ ...next, monitor });
			if (action.commit) next = { ...next, ...commitPatch(next, action.coalesceKey, action.at) };
			return next;
		}
		case 'patch': {
			const setSelectedIds = 'selectedIds' in action.patch;
			const next = syncPrimary({ ...state, ...action.patch }, setSelectedIds);
			// A selection change by patch (clear on monitor switch / cancel / reload) is a selection
			// change like any other for the sticky add target.
			return 'selectedId' in action.patch ? clearAddTargetIfOutside(next) : next;
		}
		case 'select':
		case 'selectClick':
		case 'setSelectedIds':
			return reduceSelection(state, action);
		case 'undo':
		case 'redo':
		case 'resetHistory':
		case 'setBaseline':
			return reduceHistory(state, action);
		case 'newWidget':
		case 'cloneDef':
		case 'newFromTemplate':
		case 'previewTemplate':
		case 'endPreview':
		case 'clonePreview':
		case 'enterDefEdit':
		case 'openPanel':
		case 'endDefEdit':
			return reduceDefEdit(state, action);
		case 'load':
		case 'setTheme':
		case 'replaceMonitor':
		case 'revertToBaseline':
		case 'switchMonitor':
		case 'followSaved':
			return reduceLoad(state, action);
		default:
			return state;
	}
}

export const initialEditorState = (studio: boolean, seedMonitor: MonitorLayout): EditorState => ({
	monitor: seedMonitor,
	library: undefined,
	selectedId: null,
	selectedIds: [],
	lastPrimary: null,
	selectedTheme: '',
	themeLock: true, // default: one theme across all monitors (Settings unlocks per-monitor themes)
	globalTheme: '',
	tokenOverrides: {},
	mode: { kind: 'layout' },
	undoStack: [],
	redoStack: [],
	lastSnap: null,
	historyReady: false,
	lastCommit: null,
	savedBaseline: null,
	saveSeq: 0,
	studio
});
