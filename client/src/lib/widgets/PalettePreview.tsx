import { useEffect, useRef, useState } from 'react';
import WidgetPreview from './WidgetPreview';
import type { LayoutNode } from '../core/layoutTree';
import './leftColumn.css';

/** Only visible tiles render live specimens; offscreen meters release their timers. */
export default function PalettePreview({
	type,
	node,
	size
}: {
	type?: string;
	node?: LayoutNode;
	size?: { w: number; h: number };
}) {
	const ref = useRef<HTMLSpanElement>(null);
	const [visible, setVisible] = useState(false);
	const [width, setWidth] = useState(120);
	useEffect(() => {
		const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
		observer.observe(ref.current!);
		const resize = new ResizeObserver(([entry]) =>
			setWidth(Math.max(64, Math.floor(entry.contentRect.width) - 16))
		);
		resize.observe(ref.current!);
		return () => {
			observer.disconnect();
			resize.disconnect();
		};
	}, []);
	// As tall as the content turns out, so a wide, low widget leaves no gap below it.
	const h = size
		? Math.max(24, Math.min(120, Math.ceil(size.h * Math.min(1, width / size.w))))
		: 72;
	return (
		<span ref={ref} className="st-specimen" aria-hidden="true" inert style={{ height: h + 8 }}>
			{visible && <WidgetPreview type={type} node={node} size={size} w={width} h={h} />}
		</span>
	);
}
