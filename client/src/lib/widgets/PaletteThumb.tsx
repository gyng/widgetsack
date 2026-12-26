import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import WidgetPreview from './WidgetPreview';
import type { LayoutNode } from '../core/layoutTree';
import { drawnBox, thumbFit, type Box } from '../core/thumbFit';
import './leftColumn.css';

const W = 48;
const H = 24;

/** Where the sample draws something, measured from its own corner: text, pictures and filled shapes. */
function drawnParts(root: HTMLElement): Box[] {
	const at = root.getBoundingClientRect();
	const parts: Box[] = [];
	const add = (r: DOMRect) =>
		parts.push({
			left: r.left - at.left,
			top: r.top - at.top,
			right: r.right - at.left,
			bottom: r.bottom - at.top
		});
	const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
	while (walk.nextNode()) {
		const node = walk.currentNode;
		if (node instanceof Element) {
			const { backgroundColor, backgroundImage } = getComputedStyle(node);
			const clear = /^(|none|transparent|rgba\(.*, 0\))$/;
			if (
				/^(svg|canvas|img|iframe|textarea)$/i.test(node.tagName) ||
				!clear.test(backgroundColor) ||
				!clear.test(backgroundImage)
			)
				add(node.getBoundingClientRect());
		} else {
			const range = document.createRange();
			range.selectNodeContents(node);
			add(range.getBoundingClientRect());
		}
	}
	return parts;
}

/** A tiny live sample at the right of a catalog row. Only rows in view draw one. */
export default function PaletteThumb({
	type,
	node,
	size
}: {
	type?: string;
	node?: LayoutNode;
	size?: { w: number; h: number };
}) {
	const ref = useRef<HTMLSpanElement>(null);
	const sample = useRef<HTMLSpanElement>(null);
	const [visible, setVisible] = useState(false);
	const [fit, setFit] = useState<ReturnType<typeof thumbFit> | null>(null);
	useEffect(() => {
		const observer = new IntersectionObserver(([entry]) => {
			setVisible(entry.isIntersecting);
		});
		observer.observe(ref.current!);
		return () => observer.disconnect();
	}, []);
	useEffect(() => {
		if (!visible) return setFit(null);
		// A moment later, when meters that size themselves have done so.
		const timer = setTimeout(() => {
			// Gone already when it left the view just now.
			const content = sample.current && drawnBox(drawnParts(sample.current));
			if (content) setFit(thumbFit(content, W, H));
		}, 150);
		return () => clearTimeout(timer);
	}, [visible]);
	// Revealing the fitted sample changes no canvas dimensions. Seeded previews get no next tick.
	useLayoutEffect(() => {
		// It can leave the view just as it was measured: then there is a fit but no sample.
		if (!fit || !sample.current) return;
		for (const canvas of sample.current.querySelectorAll('canvas'))
			canvas.dispatchEvent(new Event('previewshown'));
	}, [fit]);
	return (
		<span ref={ref} className="st-thumb" aria-hidden="true" inert>
			{visible && (
				<span
					ref={sample}
					style={
						fit
							? { transform: `translate(${fit.x}px, ${fit.y}px) scale(${fit.scale})` }
							: { visibility: 'hidden' }
					}
				>
					<WidgetPreview type={type} node={node} size={size} />
				</span>
			)}
		</span>
	);
}
