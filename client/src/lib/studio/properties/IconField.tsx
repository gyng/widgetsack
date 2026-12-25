// Picks a small picture from a file, for a widget's own tray or menu bar icon.
import { useRef, useState } from 'react';
import { menuBarImage } from '../../widgets/menuBarImage';
import { Action, Note } from '../kit';

export default function IconField({
	label,
	value,
	onChange
}: {
	label: string;
	value: string;
	onChange: (image: string) => void;
}) {
	const file = useRef<HTMLInputElement>(null);
	const [error, setError] = useState('');
	const choose = async (picked?: File) => {
		if (!picked) return;
		try {
			const { image } = await menuBarImage(picked);
			setError('');
			onChange(image);
		} catch (err) {
			setError((err as Error).message);
		}
	};
	// An agent's icon is SVG code; an <img> runs none of it.
	const src = value.startsWith('<') ? `data:image/svg+xml,${encodeURIComponent(value)}` : value;
	return (
		<>
			<span className="st-icon-pick">
				{value && <img className="st-icon-sample" src={src} alt="" />}
				<Action aria-label={`Upload ${label}`} onClick={() => file.current!.click()}>
					{value ? 'Change…' : 'Upload…'}
				</Action>
			</span>
			<input
				ref={file}
				type="file"
				accept="image/*"
				hidden
				aria-label={`${label}: file`}
				onChange={(e) => {
					void choose(e.currentTarget.files?.[0]);
					e.currentTarget.value = ''; // so the same file can be picked again
				}}
			/>
			{error && <Note tone="error">{error}</Note>}
		</>
	);
}
