// Crosses on the Studio stage where grid lines would meet, brighter near the pointer. Hidden unless the
// theme shows it (the Vector style does): a theme can style this, but could not track the pointer.
import { useEffect, useRef } from 'react';
import './StageGrid.css';

export default function StageGrid() {
	const ref = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const el = ref.current!;
		const world = el.parentElement!;
		const move = (e: PointerEvent) => {
			const box = el.getBoundingClientRect();
			if (!box.width) return; // hidden
			// The stage is scaled, so place the light in percent rather than pixels.
			el.style.setProperty('--px', `${((e.clientX - box.left) / box.width) * 100}%`);
			el.style.setProperty('--py', `${((e.clientY - box.top) / box.height) * 100}%`);
		};
		world.addEventListener('pointermove', move);
		return () => world.removeEventListener('pointermove', move);
	}, []);
	return <div ref={ref} className="stage-grid" aria-hidden="true" />;
}
