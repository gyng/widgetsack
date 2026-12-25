import {
	isContainer,
	isGroup,
	type LayoutNode,
	type Library,
	type MonitorLayout,
	type Rect
} from './layoutTree';
import { resolveGroup } from './solve';

export type StudioMeasurement = {
	rect: Rect;
	hidden?: boolean;
	overflow?: boolean;
	error?: string;
};
export type StudioVerification = {
	ok: boolean;
	measured: boolean;
	checked: number;
	issues: {
		id: string;
		severity: 'error' | 'warning';
		code: string;
		message: string;
		/** The other one, where a problem is between two. */
		other?: string;
	}[];
	visualReviewRequired: true;
};
/** Check actual rendered boxes against the authored tree, including namespaced group descendants. */
export function verifyStudioLayout(
	monitor: MonitorLayout,
	library: Library | undefined,
	bounds: Rect,
	measurements: Record<string, StudioMeasurement>,
	types: string[]
): StudioVerification {
	const report: StudioVerification = {
		ok: true,
		measured: bounds.w > 0 && bounds.h > 0,
		checked: 0,
		issues: [],
		visualReviewRequired: true
	};
	const seen = new Set<string>();
	const issue = (
		id: string,
		code: string,
		message: string,
		severity: 'error' | 'warning' = 'error'
	) => report.issues.push({ id, code, message, severity });
	if (!report.measured) {
		issue(monitor.root.id, 'unavailable', 'The editor has no measurable work area.');
		report.ok = false;
		return report;
	}
	const walk = (node: LayoutNode, prefix: string, depth: number, outer = false) => {
		// Said once: what is in a group that sticks out does too.
		let outside = outer;
		const id = prefix + node.id;
		if (depth > 32) {
			issue(id, 'nesting', 'Group nesting exceeds the verification limit.');
			return;
		}
		if (seen.has(id)) {
			issue(id, 'duplicate', 'Duplicate rendered identity.');
			return;
		}
		seen.add(id);
		const empty = isContainer(node) && node.children.length === 0;
		const measured = measurements[id];
		if (!empty) {
			report.checked++;
			if (!measured) issue(id, 'missing', 'The layout node is absent from the rendered editor.');
			else {
				const r = measured.rect;
				if (![r.x, r.y, r.w, r.h].every(Number.isFinite) || r.w <= 0 || r.h <= 0)
					issue(id, 'collapsed', 'The rendered box has no usable size.');
				outside =
					r.x < bounds.x - 0.5 ||
					r.y < bounds.y - 0.5 ||
					r.x + r.w > bounds.x + bounds.w + 0.5 ||
					r.y + r.h > bounds.y + bounds.h + 0.5;
				if (outside && !outer)
					issue(id, 'outside', 'The rendered box extends beyond the work area.', 'warning');
				if (measured.hidden)
					issue(id, 'hidden', 'The node is hidden by its rendered style.', 'warning');
				if (measured.overflow)
					issue(
						id,
						'overflow',
						'Text is cut off or runs past the edge; make the widget larger or the text smaller.',
						'warning'
					);
				if (measured.error) issue(id, 'render-error', measured.error);
			}
		}
		if (isContainer(node)) node.children.forEach((child) => walk(child, prefix, depth, outside));
		else if (isGroup(node.unit)) {
			const defId = node.unit.def;
			if (defId && !library?.defs.some((def) => def.id === defId))
				issue(id, 'definition', 'The referenced custom widget definition is missing.');
			const resolved = resolveGroup(node.unit, library);
			if (resolved.unsafe)
				issue(id, 'nesting', 'Custom widget references form a cycle or exceed the nesting limit.');
			else walk(resolved.child, id + '/', depth + 1, outside);
		} else if (!types.includes(node.unit.type))
			issue(id, 'type', `Unknown widget type: ${node.unit.type}`);
	};
	walk(monitor.root, '', 0);
	monitor.floating.forEach((node) => walk(node, '', 0));
	for (const [id, other] of overlaps(monitor, measurements))
		report.issues.push({
			id,
			other,
			code: 'overlap',
			message: `Covers part of "${other}". Move one of them, unless that is meant.`,
			severity: 'warning'
		});
	report.ok = report.issues.every((item) => item.severity !== 'error');
	return report;
}

/** Things that widgets are put on top of. */
const BACKDROPS = ['image', 'zone', 'spacer'];
const isBackdrop = (node: LayoutNode) =>
	!isContainer(node) && !isGroup(node.unit) && BACKDROPS.includes(node.unit.type);

/** Pairs where a free widget covers another widget: the upper one first. */
function overlaps(
	{ root, floating }: MonitorLayout,
	measurements: Record<string, StudioMeasurement>
): [string, string][] {
	const leaves = (node: LayoutNode): LayoutNode[] =>
		isContainer(node) ? node.children.flatMap(leaves) : [node];
	const flow = leaves(root);
	const all = [...flow, ...floating].filter(
		(node) => measurements[node.id] && !measurements[node.id].hidden
	);
	const across = (a: Rect, b: Rect) =>
		Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 4 &&
		Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 4;
	return all.flatMap((upper, i) =>
		flow.includes(upper) || isBackdrop(upper)
			? []
			: all
					.slice(0, i)
					.filter(
						(lower) =>
							!isBackdrop(lower) && across(measurements[upper.id].rect, measurements[lower.id].rect)
					)
					.map((lower): [string, string] => [upper.id, lower.id])
	);
}
