import { useLayoutEffect, useRef } from 'react';
import { description, settings, type Readings, type VectorConfig } from '../../core/vectorDisplay';
import { vectorCanvas } from './vectorCanvas';

export default function VectorDisplay({
	data,
	onSensorSize,
	display,
	persistence,
	phosphor,
	lettering,
	glass
}: VectorConfig & { data: Readings; onSensorSize?: (size: { w: number; h: number }) => void }) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const renderer = useRef<ReturnType<typeof vectorCanvas> | null>(null);
	useLayoutEffect(() => {
		const el = canvas.current!;
		const ctx = el.getContext('2d');
		if (!ctx) return;
		const tube = vectorCanvas(
			el,
			ctx,
			settings({ display, persistence, phosphor, lettering, glass }),
			onSensorSize
		);
		renderer.current = tube;
		return () => {
			tube.dispose();
			renderer.current = null;
		};
	}, [display, persistence, phosphor, lettering, glass, onSensorSize]);
	useLayoutEffect(() => {
		renderer.current?.update(data);
	}, [data, display, persistence, phosphor, lettering, glass, onSensorSize]);
	return (
		<canvas
			ref={canvas}
			className="np-vector-display"
			role="img"
			aria-label={description(settings({ display }).display, data)}
			style={{ display: 'block', width: '100%', height: '100%' }}
		/>
	);
}
