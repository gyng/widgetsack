// What a right-click on a node offers, on the stage or in the outline. Studio and an overlay's edit mode
// show the same menu; what only Studio can do (what else is under the pointer, other monitors, a ghost of
// what an item would make) comes in as optional props. It stays rendered while closed, so that closing it
// can hand the keyboard focus back.
import { modeOf } from '../../core/layoutMode';
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	type ButtonHTMLAttributes
} from 'react';
import { findNode, findParent } from '../../core/layoutEdit';
import {
	isContainer,
	isGroup,
	isLeaf,
	type Container,
	type Group,
	type LayoutNode,
	type MonitorLayout
} from '../../core/layoutTree';
import { copyToClipboard, openDevtools } from '../../overlay';
import type { LayoutOp } from '../ops';
import { readCopied } from './clipboard';
import { lookup } from './editorOps';
import { clampMenuToViewport } from './menuPosition';
import type { NamedNode } from './menuStack';
import { useMenuFocus } from './useMenuFocus';

export type MenuTarget = {
	/** Where it opened, in the window. */
	x: number;
	y: number;
	/** The same point in the layout. */
	world: { x: number; y: number };
	id: string;
	/** Opened on an empty grid cell, which "Add inside" then fills. */
	cellIndex?: number;
};

type Props = {
	target: MenuTarget | null;
	/** Close it, or point it at another node. */
	onTarget: (next: MenuTarget | null) => void;
	monitor: MonitorLayout;
	selected: ReadonlySet<string>;
	/** The selected floating widgets, which two or more can be lined up. */
	floatingIds: string[];
	developer: boolean;
	/** A group is open already: those in it can't be. */
	nested?: boolean;
	onOp: (op: LayoutOp) => void;
	onAdd: () => void;
	clipboard: {
		copy: (ids: string[]) => void;
		cut: (ids: string[]) => void;
		paste: () => void;
		selectAll: () => void;
	};
	/** Everything under the pointer. One entry or none shows no list. */
	stack?: NamedNode[];
	/** The item in focus would do this; null when none would. */
	onPreview?: (op: LayoutOp | null) => void;
	otherMonitors?: { key: string; name: string }[];
	onMoveToMonitor?: (id: string, monitor: string) => void;
};

type ItemProps = Pick<ButtonHTMLAttributes<HTMLButtonElement>, 'title' | 'className' | 'disabled'>;
const NAME: Record<Container['kind'], string> = { row: 'Row', col: 'Column', grid: 'Grid' };
const KINDS = ['row', 'col', 'grid'] as const;

export default function ContextMenu({ target, onTarget, onPreview, ...props }: Props) {
	const { monitor, floatingIds, developer, onOp, stack = [], otherMonitors = [] } = props;
	const node = target && lookup(target.id, monitor);
	const [element, setElement] = useState<HTMLDivElement | null>(null);
	const menuRef = useRef<HTMLDivElement | null>(null);
	const attach = useCallback((el: HTMLDivElement | null) => {
		menuRef.current = el;
		setElement(el);
	}, []);
	const close = useCallback(() => onTarget(null), [onTarget]);
	const { onKeyDown } = useMenuFocus(menuRef, target !== null, close);
	const position = useClamped(target, element);
	const open = target !== null;
	// What an empty place offers for the layout itself is one more click away.
	const [structure, setStructure] = useState(false);
	if (!open && structure) setStructure(false);
	useEffect(() => {
		if (!open) onPreview?.(null);
	}, [open, onPreview]);
	if (!target || !node) return null;

	const { id } = target;
	const isRoot = id === monitor.root.id;
	const act = (op: LayoutOp) => {
		onOp(op);
		close();
	};
	const item = (label: string, onClick: () => void, extra?: ItemProps) => (
		<button key={label} type="button" onClick={onClick} {...extra}>
			{label}
		</button>
	);
	const opItem = (label: string, op: LayoutOp, extra?: ItemProps) =>
		item(label, () => act(op), extra);
	/** Shows what it would make while the pointer or the focus is on it. */
	const previewItem = (label: string, op: LayoutOp) => (
		<button
			key={label}
			type="button"
			onClick={() => act(op)}
			onMouseEnter={() => onPreview?.(op)}
			onMouseLeave={() => onPreview?.(null)}
			onFocus={() => onPreview?.(op)}
			onBlur={() => onPreview?.(null)}
		>
			{label}
		</button>
	);
	const { copy, cut, paste, selectAll } = props.clipboard;
	/** On one of several selected things, the menu is for all of them. */
	const ids = props.selected.has(id) ? [...props.selected] : [id];
	const does = (label: string, run: () => void, extra?: ItemProps) =>
		item(
			label,
			() => {
				run();
				close();
			},
			extra
		);
	const many = ids.length > 1 ? ` ${ids.length}` : '';
	const pasteItem = does('Paste', paste, { disabled: !readCopied() });
	const copies = (
		<>
			<div className="ctx-sep" />
			{opItem(`Duplicate${many}`, { op: 'duplicate', ids })}
			{does(`Copy${many}`, () => copy(ids))}
			{does(`Cut${many}`, () => cut(ids))}
			{pasteItem}
			<div className="ctx-sep" />
		</>
	);
	const place =
		modeOf(monitor) !== 'free'
			? null
			: monitor.floating.some((l) => l.id === id)
				? opItem(
						'Move into main column',
						{ op: 'dock', id },
						{ title: 'Line it up with the other widgets there, instead of placing it freely' }
					)
				: findNode(monitor.root, id) &&
					opItem('Place freely', { op: 'float', id }, { title: 'Take it out, to put it anywhere' });
	const remove = opItem(
		`Remove${many}`,
		ids.length > 1 ? { op: 'cut', ids } : { op: 'remove', id },
		{ className: 'rm' }
	);

	const forGroup = (group: Group) => (
		<>
			{group.def
				? opItem('Edit custom widget…', { op: 'editDef', defId: group.def })
				: !props.nested && opItem('Edit parts', { op: 'openPanel', id })}
			{group.def
				? opItem(
						'Unlink',
						{ op: 'unlink', id },
						{ title: 'Keep this copy as it is, apart from the shared widget' }
					)
				: opItem(
						'Save to My widgets',
						{ op: 'makeWidget', id },
						{ title: 'Keep this group as a reusable custom widget in My widgets' }
					)}
			{opItem('Ungroup', { op: 'ungroup', id }, { title: 'Split into separate widgets' })}
			{!props.nested && place}
			{copies}
			{remove}
		</>
	);
	const forWidget = () => (
		<>
			{opItem(
				'Save to My widgets',
				{ op: 'makeWidget', id },
				{ title: 'Keep this widget as a reusable custom widget in My widgets' }
			)}
			{!props.nested && place}
			{copies}
			{remove}
		</>
	);
	const forContainer = (container: Container) => {
		const parent = findParent(monitor.root, id);
		const { cellIndex } = target;
		return (
			<>
				{!isRoot && opItem('Select', { op: 'select', id })}
				{parent && opItem('Select parent', { op: 'select', id: parent.id })}
				<Separator title="Split" />
				{previewItem('Into rows', { op: 'split', id, dir: 'rows', cellIndex })}
				{previewItem('Into columns', { op: 'split', id, dir: 'cols', cellIndex })}
				{previewItem('Into 2×2 grid', { op: 'split', id, dir: 'grid', cellIndex })}
				{container.kind === 'row' &&
					opItem('Convert to column', { op: 'patchContainer', id, patch: { kind: 'col' } })}
				{container.kind === 'col' &&
					opItem('Convert to row', { op: 'patchContainer', id, patch: { kind: 'row' } })}
				<Separator title="Add inside" />
				{KINDS.map((kind) =>
					previewItem(`${NAME[kind]} inside`, {
						op: 'addContainer',
						kind,
						containerId: id,
						index: cellIndex
					})
				)}
				{container.children.some(isContainer) && opItem('Collapse cells', { op: 'collapse', id })}
				{container.children.length >= 2 &&
					opItem('Distribute evenly', { op: 'distributeEvenly', containerId: id })}
				{parent && (
					<>
						<Separator title="Add beside" />
						{KINDS.map((kind) =>
							previewItem(`${NAME[kind]} beside`, { op: 'addBeside', kind, id })
						)}
					</>
				)}
			</>
		);
	};
	const copyDebug = async (what: LayoutNode) => {
		const json = JSON.stringify(what, null, 2);
		close();
		if (!(await copyToClipboard(json)))
			console.log('[canvas] copy debug (clipboard unavailable):\n' + json);
	};

	return (
		<>
			<button type="button" className="ctx-backdrop" aria-label="Close menu" onClick={close} />
			<div
				ref={attach}
				className="ctx st-menu"
				role="menu"
				aria-label="Widget actions"
				tabIndex={-1}
				onKeyDown={onKeyDown}
				style={position ?? { left: target.x, top: target.y }}
			>
				{stack.length > 1 && (
					<>
						<span className="ctx-hd">Select ({stack.length})</span>
						{stack.map((s) => (
							<button
								key={s.id}
								type="button"
								className={s.id === id ? 'cur' : undefined}
								onClick={() => {
									onOp({ op: 'select', id: s.id });
									onTarget({ ...target, id: s.id, cellIndex: undefined });
								}}
							>
								{s.label}
							</button>
						))}
						<div className="ctx-sep" />
					</>
				)}
				{isRoot && (
					<>
						{item('Add widget…', () => {
							close();
							props.onAdd();
						})}
						{pasteItem}
						{does('Select all', selectAll)}
						<div className="ctx-sep" />
						{!structure && target.cellIndex === undefined && (
							<button type="button" onClick={() => setStructure(true)}>
								Rows and columns…
							</button>
						)}
					</>
				)}
				{isContainer(node)
					? (!isRoot || structure || target.cellIndex !== undefined) && forContainer(node)
					: isGroup(node.unit)
						? forGroup(node.unit)
						: forWidget()}
				{floatingIds.length >= 2 && floatingIds.includes(id) && (
					<>
						<Separator title={`Align (${floatingIds.length})`} />
						{EDGES.map(([edge, label]) =>
							opItem(label, { op: 'alignSelected', ids: floatingIds, edge })
						)}
						{floatingIds.length >= 3 && (
							<>
								<span className="ctx-hd">Distribute</span>
								{(['horizontal', 'vertical'] as const).map((axis) =>
									opItem(
										axis === 'horizontal' ? 'Distribute horizontally' : 'Distribute vertically',
										{
											op: 'distributeSelected',
											ids: floatingIds,
											axis
										}
									)
								)}
							</>
						)}
					</>
				)}
				{isLeaf(node) && otherMonitors.length > 0 && (
					<>
						<Separator title="Move to" />
						{otherMonitors.map((other) => (
							<button
								key={other.key}
								type="button"
								onClick={() => {
									props.onMoveToMonitor?.(id, other.key);
									close();
								}}
							>
								→ {other.name}
							</button>
						))}
					</>
				)}
				{developer && (
					<>
						<div className="ctx-sep" />
						{item('Copy debug JSON', () => void copyDebug(node))}
						{item(
							'Inspect (devtools)',
							() => {
								openDevtools();
								close();
							},
							{ title: 'Open the webview inspector for CSS development' }
						)}
					</>
				)}
			</div>
		</>
	);
}

const EDGES = [
	['left', 'Align left'],
	['centre', 'Align centres'],
	['right', 'Align right'],
	['top', 'Align top'],
	['middle', 'Align middles'],
	['bottom', 'Align bottom']
] as const;

function Separator({ title }: { title: string }) {
	return (
		<>
			<div className="ctx-sep" />
			<span className="ctx-hd">{title}</span>
		</>
	);
}

/** Opens at the pointer, shifted to stay in the window. It can grow after the first paint (fonts, what is
 * listed), so any new size is measured again. */
function useClamped(target: MenuTarget | null, element: HTMLElement | null) {
	const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
	const [measuredFor, setMeasuredFor] = useState(target);
	if (target !== measuredFor) {
		setMeasuredFor(target);
		if (!target) setPosition(null);
	}
	useLayoutEffect(() => {
		if (!target || !element) return;
		const clamp = () => {
			const { width, height } = element.getBoundingClientRect();
			const { innerWidth, innerHeight } = window;
			setPosition(clampMenuToViewport(target.x, target.y, width, height, innerWidth, innerHeight));
		};
		clamp();
		const resized = new ResizeObserver(clamp);
		resized.observe(element);
		return () => resized.disconnect();
	}, [target, element]);
	return position;
}
