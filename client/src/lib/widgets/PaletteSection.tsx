import { Children, useEffect, useRef, useState, type ReactNode } from 'react';
import { Item } from '../studio/kit';
import './leftColumn.css';

// Ids of the sections the user switched away from their default (which is open for most).
const KEY = 'widgetsack.palette.collapsed';
function readFlipped(): string[] {
	try {
		const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
		return Array.isArray(value)
			? value.filter((entry): entry is string => typeof entry === 'string')
			: [];
	} catch {
		return [];
	}
}

/** A bold name above its rows; click the name to fold them away. Stable ids keep that choice. */
export default function PaletteSection({
	id,
	label,
	searching = false,
	tiles = false,
	folded = false,
	top = false,
	setup,
	onReveal,
	children
}: {
	id: string;
	label: string;
	searching?: boolean;
	tiles?: boolean;
	/** Starts closed. */
	folded?: boolean;
	/** Stands on its own, not inside Templates or Widgets. */
	top?: boolean;
	setup?: ReactNode;
	/** Given: open, scroll here and take focus, then report back. Must be stable. */
	onReveal?: () => void;
	children: ReactNode;
}) {
	const [flipped, setFlipped] = useState(() => readFlipped().includes(id));
	const button = useRef<HTMLButtonElement>(null);
	const open = searching || flipped === folded;
	useEffect(() => {
		if (!onReveal) return;
		setFlipped(folded);
		button.current!.focus();
		button.current!.scrollIntoView({ block: 'start' });
		onReveal();
	}, [onReveal, folded]);
	const toggle = () => {
		const next = !flipped;
		setFlipped(next);
		try {
			const saved = readFlipped().filter((entry) => entry !== id);
			if (next) saved.push(id);
			localStorage.setItem(KEY, JSON.stringify(saved));
		} catch {
			/* Preference storage must not block the catalog. */
		}
	};
	return (
		<section className="st-group" data-top={top || undefined} aria-label={label}>
			{searching ? (
				<h3 className="st-group-name">{label}</h3>
			) : (
				<Item
					ref={button}
					quiet
					name={label}
					meta={open ? '–' : `${Children.count(children)} +`}
					// Apart from a widget or template of the same name in the list.
					aria-label={`${label} section`}
					aria-expanded={open}
					onClick={toggle}
				/>
			)}
			{open && setup}
			{open && (tiles ? <div className="st-tiles">{children}</div> : children)}
		</section>
	);
}
