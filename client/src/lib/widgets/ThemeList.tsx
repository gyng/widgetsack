// The studio's theme picker (Themes page): the synthetic "Default" reset, then the built-in presets by
// group, then the user's own themes. Each card is painted in its theme's own surface and text colour,
// with two bars for accent and text. Built-ins are immutable, so they only offer Duplicate; user themes
// also get Edit and Delete. A filter appears once the list is long enough to be worth searching.
import { useState, type ReactNode } from 'react';
import { DEFAULT_THEME_SWATCH } from '../core/builtinThemes';
import type { Swatch } from '../core/tokens';
import { Action, Input, Label, Note } from '../studio/kit';
import './ThemeList.css';

/** Case-insensitive substring filter over a list of labels (pure — unit-tested). Empty query → all. */
export function filterThemes(names: string[], query: string): string[] {
	const q = query.trim().toLowerCase();
	if (!q) return names;
	return names.filter((n) => n.toLowerCase().includes(q));
}

/** Show the filter box only once the combined list is long enough that scanning it is tedious. */
const FILTER_THRESHOLD = 8;

export type ThemeItem = { value: string; label: string; swatch?: Swatch; note?: string };
/** `note` is shown under the group's name. */
export type ThemeGroup = { key: string; label: string; note?: ReactNode; items: ThemeItem[] };

const DEFAULT_ITEM: ThemeItem = { value: '', label: 'Default', swatch: DEFAULT_THEME_SWATCH };

type Actions = {
	onEdit?: (value: string) => void;
	onDuplicate?: (value: string) => void;
	onDelete?: (value: string) => void;
};

function ThemeCard({
	item: { value, label, swatch, note },
	active,
	onPick,
	onEdit,
	onDuplicate,
	onDelete
}: { item: ThemeItem; active: boolean; onPick: (value: string) => void } & Actions) {
	return (
		<div
			className="st-theme"
			data-theme-value={value}
			data-on={active}
			data-actions={Boolean(onDuplicate)}
			style={swatch && { background: swatch.bg, color: swatch.fg }}
		>
			<button
				type="button"
				className="st-theme-main"
				title={label}
				aria-pressed={active}
				onClick={() => onPick(value)}
			>
				<span className="st-theme-name">
					<span className="st-item-name">{label}</span>
					{note && <small>{note}</small>}
				</span>
				{swatch && (
					<span className="st-theme-bars" aria-hidden="true">
						<i style={{ background: swatch.accent }} />
						<i style={{ background: swatch.fg }} />
					</span>
				)}
			</button>
			{onDuplicate && (
				<span className="st-theme-actions">
					{onEdit && (
						<Action aria-label={`Edit ${label} CSS`} onClick={() => onEdit(value)}>
							Edit
						</Action>
					)}
					<Action
						title="Make an editable copy"
						aria-label={`Duplicate ${label}`}
						onClick={() => onDuplicate(value)}
					>
						Duplicate
					</Action>
					{onDelete && (
						<Action aria-label={`Delete ${label}`} onClick={() => onDelete(value)}>
							Delete
						</Action>
					)}
				</span>
			)}
		</div>
	);
}

export type ThemeListProps = {
	groups: ThemeGroup[]; // built-in presets, grouped (item.value = `builtin:<id>`)
	userThemes: ThemeItem[]; // the user's own themes (value = filename), with parsed swatches
	active: string; // current selection ('' = default)
	onPick: (value: string) => void;
	onEdit: (name: string) => void; // user themes only
	onDuplicate: (value: string) => void; // built-ins + user (built-ins fork to a copy)
	onDelete: (name: string) => void; // user themes only
};

export default function ThemeList({
	groups,
	userThemes,
	active,
	onPick,
	onEdit,
	onDuplicate,
	onDelete
}: ThemeListProps) {
	const [query, setQuery] = useState('');
	const q = query.trim().toLowerCase();
	const match = (label: string) => q === '' || label.toLowerCase().includes(q);

	// Filter every section by label; drop sections that end up empty.
	const shownGroups = groups
		.map((g) => ({ ...g, items: g.items.filter((it) => match(it.label)) }))
		.filter((g) => g.items.length > 0);
	const shownUser = userThemes.filter((it) => match(it.label));
	const showDefault = match(DEFAULT_ITEM.label);

	const total = groups.reduce((n, g) => n + g.items.length, 0) + userThemes.length + 1; // + default
	const shown =
		shownGroups.reduce((n, g) => n + g.items.length, 0) + shownUser.length + (showDefault ? 1 : 0);

	const cards = (items: ThemeItem[], actions: Actions = {}): ReactNode => (
		<div className="st-themes" data-wide={Boolean(actions.onDelete)}>
			{items.map((item) => (
				<ThemeCard
					key={item.value}
					item={item}
					active={active === item.value}
					onPick={onPick}
					{...actions}
				/>
			))}
		</div>
	);

	return (
		<>
			{total - 1 > FILTER_THRESHOLD && (
				<div className="st-filter">
					<Input
						type="search"
						value={query}
						placeholder="Filter themes"
						aria-label="Filter themes"
						onChange={(e) => setQuery(e.currentTarget.value)}
					/>
					<span className="st-mute">{shown !== total ? `${shown} / ${total}` : total}</span>
				</div>
			)}
			{shown === 0 && <Note>No themes match.</Note>}
			{showDefault && cards([DEFAULT_ITEM])}
			{shownUser.length > 0 && (
				<section>
					<Label>Your themes</Label>
					{cards(shownUser, { onEdit, onDuplicate, onDelete })}
				</section>
			)}
			{shownGroups.map((g) => (
				<section key={g.key}>
					<Label>{g.label}</Label>
					{g.note}
					{cards(g.items, { onDuplicate })}
				</section>
			))}
		</>
	);
}
