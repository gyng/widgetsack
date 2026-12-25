import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import Select from './Select';
import type { SelectOption } from './selectOptions';

const SMALL: SelectOption[] = [
	{ value: 'a', label: 'Apple' },
	{ value: 'b', label: 'Banana' },
	{ value: 'c', label: 'Cherry' }
];

const SENSORS: SelectOption[] = Array.from({ length: 12 }, (_, i) => ({
	value: `s.${i}`,
	label: `Sensor ${i}`,
	hint: `s.${i}`
}));

it.each([false, true])(
	'supports viewport-bounded wrapping monitor menus (searchable=%s)',
	(searchable) => {
		render(
			<Select
				value="a"
				options={SMALL}
				onChange={vi.fn()}
				searchable={searchable}
				menuMinWidth={480}
				wrapOptions
			/>
		);
		fireEvent.click(screen.getByRole('combobox'));
		expect(document.querySelector('.np-select-menu')).toHaveClass('wrap-options');
		expect(document.querySelector('.np-select-menu')).toHaveStyle({ boxSizing: 'border-box' });
	}
);

describe('Select (listbox variant: small closed set)', () => {
	// Downshift's useSelect trigger carries role="combobox" (ARIA 1.2) but is a <button>, not an <input>.
	it('shows the selected option label and the placeholder when empty', () => {
		const { rerender } = render(
			<Select value="" options={SMALL} onChange={vi.fn()} placeholder="(pick)" />
		);
		expect(screen.getByRole('combobox')).toHaveTextContent('(pick)');
		rerender(<Select value="b" options={SMALL} onChange={vi.fn()} placeholder="(pick)" />);
		expect(screen.getByRole('combobox')).toHaveTextContent('Banana');
	});

	it('opens on click and selecting an option calls onChange with its value', () => {
		const onChange = vi.fn();
		render(<Select value="a" options={SMALL} onChange={onChange} />);
		fireEvent.click(screen.getByRole('combobox'));
		fireEvent.click(screen.getByText('Cherry'));
		expect(onChange).toHaveBeenCalledWith('c');
	});

	it('is a button, not a text input, for a small set (no typeahead)', () => {
		render(<Select value="a" options={SMALL} onChange={vi.fn()} />);
		expect(screen.getByRole('combobox').tagName).toBe('BUTTON');
		expect(document.querySelector('.np-select-input')).toBeNull();
	});
});

describe('Select (combobox variant: typeahead)', () => {
	it('renders a typeahead input for a long list and filters as you type', () => {
		const onChange = vi.fn();
		render(<Select value="" options={SENSORS} onChange={onChange} searchable />);
		const input = screen.getByRole('combobox');
		fireEvent.change(input, { target: { value: 'Sensor 7' } });
		fireEvent.click(screen.getByText('Sensor 7'));
		expect(onChange).toHaveBeenCalledWith('s.7');
	});

	it('Enter picks the first match while typing; without a search it picks nothing', () => {
		const onChange = vi.fn();
		render(<Select value="" options={SENSORS} onChange={onChange} />);
		const input = screen.getByRole('combobox');
		fireEvent.click(input);
		fireEvent.keyDown(input, { key: 'Enter' });
		expect(onChange).not.toHaveBeenCalled();
		fireEvent.click(input);
		fireEvent.change(input, { target: { value: 'sensor 1' } });
		fireEvent.keyDown(input, { key: 'a' });
		fireEvent.keyDown(input, { key: 'Enter' });
		expect(onChange).toHaveBeenCalledExactlyOnceWith('s.1');
		expect(input).toHaveAttribute('aria-expanded', 'false');
	});

	it('opens the menu on a plain click of the input (not just the ▾ caret)', () => {
		const onChange = vi.fn();
		render(<Select value="" options={SENSORS} onChange={onChange} searchable />);
		fireEvent.click(screen.getByRole('combobox')); // click the field itself
		fireEvent.click(screen.getByText('Sensor 5')); // the list is open → pick from it
		expect(onChange).toHaveBeenCalledWith('s.5');
	});

	it('closes the menu when focus leaves the input', () => {
		render(<Select value="" options={SENSORS} onChange={vi.fn()} searchable />);
		const input = screen.getByRole('combobox');
		fireEvent.click(input);
		expect(input.getAttribute('aria-expanded')).toBe('true');
		fireEvent.blur(input, { relatedTarget: document.body });
		expect(input.getAttribute('aria-expanded')).toBe('false');
	});

	it('accepts a typed custom value when allowCustom (commits live, like the sensor field)', () => {
		const onChange = vi.fn();
		render(<Select value="" options={SENSORS} onChange={onChange} allowCustom />);
		const input = screen.getByRole('combobox');
		fireEvent.change(input, { target: { value: 'my.custom.sensor' } });
		expect(onChange).toHaveBeenLastCalledWith('my.custom.sensor');
	});

	it('shows the option hint (e.g. the raw sensor id) alongside the label', () => {
		render(<Select value="" options={SENSORS} onChange={vi.fn()} allowCustom />);
		fireEvent.click(screen.getByLabelText('Toggle options'));
		// an option row renders both its label and its dim hint (the raw id)
		expect(screen.getByText('Sensor 3')).toBeInTheDocument();
		expect(screen.getByText('s.3', { selector: '.np-select-opt-hint' })).toBeInTheDocument();
	});
});

describe('Select (listbox: controlled value changes, keyboard, positioning)', () => {
	afterEach(() => vi.restoreAllMocks());

	it('reflects an external value change and empties the trigger when nothing matches', () => {
		const { rerender } = render(<Select value="a" options={SMALL} onChange={vi.fn()} />);
		const value = () => screen.getByRole('combobox').querySelector('.np-select-value')?.textContent;
		expect(value()).toBe('Apple');
		rerender(<Select value="b" options={SMALL} onChange={vi.fn()} />);
		expect(value()).toBe('Banana');
		// a stale/unknown stored value matches no option; with no placeholder the trigger is empty
		rerender(<Select value="zzz" options={SMALL} onChange={vi.fn()} />);
		expect(value()).toBe('');
	});

	it('typeahead: pressing a character key highlights the matching option', () => {
		render(<Select value="" options={SMALL} onChange={vi.fn()} />);
		const trigger = screen.getByRole('combobox');
		fireEvent.click(trigger); // open
		fireEvent.keyDown(trigger, { key: 'c' });
		const cherry = screen.getByText('Cherry').closest('li') as HTMLElement;
		expect(cherry.getAttribute('data-highlighted')).toBe('true');
	});

	it('flips the menu above the trigger when there is little room below', () => {
		// Anchor the trigger near the bottom of the viewport: below < 200 and top > below → flip up.
		const h = window.innerHeight;
		vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
			x: 8,
			y: h - 68,
			top: h - 68,
			left: 8,
			right: 208,
			bottom: h - 44,
			width: 200,
			height: 24,
			toJSON: () => ({})
		} as DOMRect);
		render(<Select value="a" options={SMALL} onChange={vi.fn()} />);
		fireEvent.click(screen.getByRole('combobox'));
		const menu = document.querySelector('.np-select-menu') as HTMLElement;
		expect(menu.style.bottom).toBe('70px'); // innerHeight - top + 2
		expect(menu.style.top).toBe('');
	});

	it('shows an option’s hint in the open menu', () => {
		const themed: SelectOption[] = [
			{ value: 'day', label: 'Day', hint: 'light' },
			{ value: 'mono', label: 'Mono' }
		];
		render(<Select value="day" options={themed} onChange={vi.fn()} />);
		const trigger = screen.getByRole('combobox');
		fireEvent.click(trigger);
		const rows = document.querySelectorAll('.np-select-menu .np-select-option');
		expect(rows[0].querySelector('.np-select-opt-hint')?.textContent).toBe('light');
		expect(rows[1].querySelector('.np-select-opt-hint')).toBeNull();
	});
});

describe('Select (combobox: external value + selection behaviours)', () => {
	it('re-syncs the input when the value changes from outside, clearing it for an unknown value', () => {
		const { rerender } = render(
			<Select value="s.1" options={SENSORS} onChange={vi.fn()} searchable />
		);
		const input = screen.getByRole('combobox') as HTMLInputElement;
		expect(input.value).toBe('Sensor 1');
		rerender(<Select value="s.2" options={SENSORS} onChange={vi.fn()} searchable />);
		expect(input.value).toBe('Sensor 2');
		rerender(<Select value="nope" options={SENSORS} onChange={vi.fn()} searchable />);
		expect(input.value).toBe('');
	});

	it('Escape with the menu closed clears the filter text without committing a value', () => {
		const onChange = vi.fn();
		render(<Select value="s.1" options={SENSORS} onChange={onChange} searchable />);
		const input = screen.getByRole('combobox') as HTMLInputElement;
		fireEvent.keyDown(input, { key: 'Escape' });
		expect(input.value).toBe('');
		expect(onChange).not.toHaveBeenCalled();
	});

	it('selecting a listed option in free-text mode commits and shows its raw id', () => {
		const onChange = vi.fn();
		render(<Select value="" options={SENSORS} onChange={onChange} allowCustom />);
		const input = screen.getByRole('combobox') as HTMLInputElement;
		fireEvent.click(input); // open
		fireEvent.click(screen.getByText('Sensor 4'));
		expect(onChange).toHaveBeenCalledWith('s.4');
		expect(input.value).toBe('s.4');
	});

	it('shows the full list when the free-text value exactly matches an option id', () => {
		render(<Select value="s.3" options={SENSORS} onChange={vi.fn()} allowCustom />);
		fireEvent.click(screen.getByRole('combobox'));
		expect(document.querySelectorAll('.np-select-option').length).toBe(SENSORS.length);
	});
});

describe('Select (listbox: defaultValue shows the effective default)', () => {
	it('renders the default option as selected, labelled "(default)", while the value is unset', () => {
		const onChange = vi.fn();
		render(<Select value="" options={SMALL} onChange={onChange} defaultValue="a" />);
		const trigger = screen.getByRole('combobox');
		expect(trigger).toHaveTextContent('Apple (default)');
		fireEvent.click(trigger);
		const rows = document.querySelectorAll('.np-select-menu .np-select-option');
		expect(rows[0].getAttribute('data-selected')).toBe('true');
		expect(rows[0].querySelector('.np-select-opt-label')?.textContent).toBe('Apple (default)');
		expect(rows[1].querySelector('.np-select-opt-label')?.textContent).toBe('Banana');
		// Picking writes the plain option value — never the "(default)" decoration.
		fireEvent.click(screen.getByText('Banana'));
		expect(onChange).toHaveBeenCalledWith('b');
	});

	it('drops the "(default)" label once a value is set explicitly', () => {
		render(<Select value="a" options={SMALL} onChange={vi.fn()} defaultValue="a" />);
		expect(screen.getByRole('combobox').querySelector('.np-select-value')?.textContent).toBe(
			'Apple'
		);
	});
});

describe('Select (combobox: deferred commit + select-all on focus)', () => {
	it('commitOn="blur" holds keystrokes and commits ONCE on blur', () => {
		const onChange = vi.fn();
		render(
			<Select value="s.1" options={SENSORS} onChange={onChange} allowCustom commitOn="blur" />
		);
		const input = screen.getByRole('combobox') as HTMLInputElement;
		fireEvent.change(input, { target: { value: 'my.se' } });
		fireEvent.change(input, { target: { value: 'my.sensor' } });
		expect(onChange).not.toHaveBeenCalled();
		fireEvent.blur(input);
		expect(onChange).toHaveBeenCalledTimes(1);
		expect(onChange).toHaveBeenCalledWith('my.sensor');
	});

	it('commitOn="blur" commits on Enter with the menu closed and skips an unchanged value', () => {
		const onChange = vi.fn();
		render(
			<Select value="s.1" options={SENSORS} onChange={onChange} allowCustom commitOn="blur" />
		);
		const input = screen.getByRole('combobox') as HTMLInputElement;
		fireEvent.keyDown(input, { key: 'Enter' }); // untouched → nothing to commit
		expect(onChange).not.toHaveBeenCalled();
		fireEvent.change(input, { target: { value: 'typed.id' } });
		fireEvent.click(screen.getByLabelText('Toggle options')); // close the menu the change opened
		fireEvent.keyDown(input, { key: 'Enter' });
		expect(onChange).toHaveBeenCalledTimes(1);
		expect(onChange).toHaveBeenCalledWith('typed.id');
	});

	it('commitOn="blur": a word that finds options takes the first on Enter, and nothing on blur', () => {
		const onChange = vi.fn();
		render(
			<Select value="s.1" options={SENSORS} onChange={onChange} allowCustom commitOn="blur" />
		);
		const input = screen.getByRole('combobox') as HTMLInputElement;
		fireEvent.focus(input);
		fireEvent.change(input, { target: { value: 'sensor' } });
		fireEvent.blur(input);
		expect(onChange).not.toHaveBeenCalled();
		expect(input.value).toBe('Sensor 1');
		fireEvent.focus(input);
		fireEvent.change(input, { target: { value: 'sensor' } });
		fireEvent.keyDown(input, { key: 'Enter' });
		expect(onChange).toHaveBeenCalledExactlyOnceWith('s.0');
	});

	it('commitOn="blur": typing the current value again keeps it, though it is not listed', () => {
		const onChange = vi.fn();
		render(
			<Select value="ens" options={SENSORS} onChange={onChange} allowCustom commitOn="blur" />
		);
		const input = screen.getByRole('combobox') as HTMLInputElement;
		fireEvent.focus(input);
		fireEvent.change(input, { target: { value: 'en' } });
		fireEvent.change(input, { target: { value: 'ens' } });
		fireEvent.keyDown(input, { key: 'Enter' });
		expect(onChange).not.toHaveBeenCalled();
	});

	it('commitOn="blur": Escape, Escape, blur leaves the binding alone (no silent clear)', () => {
		// Downshift's second Escape (menu already closed) empties the input; that must not become a
		// commit of '' on blur — the field reverts to the current value instead.
		const onChange = vi.fn();
		render(
			<Select value="s.1" options={SENSORS} onChange={onChange} allowCustom commitOn="blur" />
		);
		const input = screen.getByRole('combobox') as HTMLInputElement;
		fireEvent.click(input); // open
		fireEvent.keyDown(input, { key: 'Escape' }); // close
		fireEvent.keyDown(input, { key: 'Escape' }); // would clear the text
		expect(input.value).toBe('Sensor 1');
		fireEvent.blur(input, { relatedTarget: screen.getByLabelText('Toggle options') });
		expect(onChange).not.toHaveBeenCalled();
	});

	it('commitOn="blur": blurring with a highlighted row picks it — ONE commit, never the partial text', () => {
		const onChange = vi.fn();
		render(<Select value="" options={SENSORS} onChange={onChange} allowCustom commitOn="blur" />);
		const input = screen.getByRole('combobox') as HTMLInputElement;
		fireEvent.change(input, { target: { value: 'Sensor 7' } });
		fireEvent.keyDown(input, { key: 'ArrowDown' }); // highlight the (only) match
		fireEvent.blur(input, { relatedTarget: screen.getByLabelText('Toggle options') }); // Tab away
		expect(onChange).toHaveBeenCalledTimes(1);
		expect(onChange).toHaveBeenCalledWith('s.7');
		expect(input.value).toBe('Sensor 7');
		expect(input.getAttribute('aria-expanded')).toBe('false'); // Downshift still saw the blur
	});

	it('commitOn="blur": Escape after typing reverts to the current value and commits nothing', () => {
		const onChange = vi.fn();
		render(
			<Select value="s.1" options={SENSORS} onChange={onChange} allowCustom commitOn="blur" />
		);
		const input = screen.getByRole('combobox') as HTMLInputElement;
		fireEvent.change(input, { target: { value: 'my.se' } });
		fireEvent.keyDown(input, { key: 'Escape' }); // cancel the edit
		expect(input.value).toBe('Sensor 1');
		fireEvent.blur(input);
		fireEvent.keyDown(input, { key: 'Enter' });
		expect(onChange).not.toHaveBeenCalled();
	});

	it('commitOn="blur": an untouched or unchanged field never commits on blur', () => {
		const onChange = vi.fn();
		const { rerender } = render(
			<Select value="s.1" options={SENSORS} onChange={onChange} allowCustom commitOn="blur" />
		);
		const input = screen.getByRole('combobox') as HTMLInputElement;
		fireEvent.change(input, { target: { value: 'half' } });
		// undo / reset from outside while typing: the text re-syncs and the stale keystrokes are dropped
		rerender(
			<Select value="s.2" options={SENSORS} onChange={onChange} allowCustom commitOn="blur" />
		);
		expect(input.value).toBe('Sensor 2');
		fireEvent.blur(input);
		// ending up with the current id verbatim is not a change either (no no-op write / undo step)
		fireEvent.change(input, { target: { value: 's.2x' } });
		fireEvent.change(input, { target: { value: 's.2' } });
		fireEvent.blur(input);
		expect(onChange).not.toHaveBeenCalled();
	});

	it('commitOn="blur": picking a listed option still commits immediately (and Enter picks a highlight)', () => {
		const onChange = vi.fn();
		const select = (value: string) => (
			<Select value={value} options={SENSORS} onChange={onChange} allowCustom commitOn="blur" />
		);
		const { rerender } = render(select(''));
		const input = screen.getByRole('combobox') as HTMLInputElement;
		fireEvent.click(input);
		fireEvent.click(screen.getByText('Sensor 4'));
		expect(onChange).toHaveBeenCalledWith('s.4');
		rerender(select('s.4'));
		onChange.mockClear();
		// Open, arrow to highlight the first row, Enter → Downshift's pick wins (one commit, the option).
		fireEvent.click(input);
		fireEvent.keyDown(input, { key: 'ArrowDown' });
		fireEvent.keyDown(input, { key: 'Home' });
		fireEvent.keyDown(input, { key: 'Enter' });
		expect(onChange).toHaveBeenCalledTimes(1);
		expect(onChange).toHaveBeenCalledWith('s.0');
	});

	it('selectAllOnFocus selects the whole text on focus', () => {
		render(
			<Select value="s.2" options={SENSORS} onChange={vi.fn()} allowCustom selectAllOnFocus />
		);
		const input = screen.getByRole('combobox') as HTMLInputElement;
		const select = vi.spyOn(input, 'select');
		fireEvent.focus(input);
		expect(select).toHaveBeenCalled();
	});
});

it('uses Escape only while its list is open', () => {
	render(<Select value="a" options={SMALL} onChange={vi.fn()} aria-label="Fruit" />);
	const field = screen.getByRole('combobox');
	const escape = () => fireEvent.keyDown(field, { key: 'Escape' });
	expect(escape()).toBe(true);
	fireEvent.click(field);
	expect(escape()).toBe(false);
});

it('groups its options under headings, and shows what each says now', () => {
	let now = '4%';
	const options = [
		{ value: 'cpu', label: 'CPU', hint: 'cpu.total', now: () => now, group: 'Processor' },
		{ value: 'freq', label: 'CPU speed', hint: 'cpu.freq', group: 'Processor' },
		{ value: 'mem', label: 'Memory', now: () => '', group: 'Memory' }
	];
	render(<Select value="cpu" options={options} onChange={vi.fn()} searchable />);
	fireEvent.click(screen.getByRole('combobox'));
	const texts = (of: string) => [...document.querySelectorAll(of)].map((el) => el.textContent);
	expect(texts('.np-select-group')).toEqual(['Processor', 'Memory']);
	expect(texts('.np-select-opt-hint')).toEqual(['4%', 'cpu.freq']);
	now = '9%';
	fireEvent.change(screen.getByRole('combobox'), { target: { value: 'cpu.t' } });
	expect(texts('.np-select-option')).toEqual(['CPU9%']);
});
