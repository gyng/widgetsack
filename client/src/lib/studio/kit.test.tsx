import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	Action,
	Actions,
	Field,
	Hidden,
	Head,
	Input,
	InsetInput,
	Item,
	Label,
	MoreMenu,
	Note,
	Pair,
	Range,
	Section,
	Switch,
	TextArea
} from './kit';

describe('Studio kit', () => {
	it('opens a section in place and keeps closed content out of the page', () => {
		const onToggle = vi.fn();
		render(
			<Section title="Position" meta="free" onToggle={onToggle}>
				<Input aria-label="x" />
			</Section>
		);
		const toggle = screen.getByRole('button', { name: /Position/ });
		expect(toggle).toHaveAttribute('aria-expanded', 'false');
		expect(screen.queryByLabelText('x')).toBeNull();
		fireEvent.click(toggle);
		expect(screen.getByLabelText('x')).toBeVisible();
		expect(onToggle).toHaveBeenCalledWith(true);
	});

	it('leaves a controlled section to its owner', () => {
		render(
			<Section title="Code" open={false}>
				hidden
			</Section>
		);
		fireEvent.click(screen.getByRole('button', { name: 'Code' }));
		expect(screen.queryByText('hidden')).toBeNull();
	});

	it('names each control by its field', () => {
		render(
			<>
				<Head title="Clock">
					<Action tone="primary">Save</Action>
				</Head>
				<Label>Time</Label>
				<Field label="Seconds" help="Shows seconds">
					<Switch defaultChecked />
				</Field>
				<Field label="Notes" stack dirty>
					<TextArea code />
				</Field>
				<Pair>
					<InsetInput label="w" defaultValue="40" />
				</Pair>
				<Actions>
					<Action tone="danger">Remove</Action>
				</Actions>
			</>
		);
		expect(screen.getByRole('checkbox', { name: /Seconds/ })).toBeChecked();
		expect(screen.getByRole('textbox', { name: 'Notes' })).toBeVisible();
		expect(screen.getByRole('textbox', { name: 'w' })).toHaveValue('40');
		expect(screen.getByRole('heading', { name: 'Clock', level: 1 })).toBeVisible();
	});

	it('keeps row actions separate from selecting the row', () => {
		const select = vi.fn();
		const remove = vi.fn();
		render(
			<Item
				name="Clock"
				meta="2"
				on
				indent={1}
				onClick={select}
				actions={<Action onClick={remove}>Remove</Action>}
			/>
		);
		fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
		expect(remove).toHaveBeenCalledOnce();
		expect(select).not.toHaveBeenCalled();
	});

	it('announces errors only', () => {
		render(
			<>
				<Note tone="error">Could not connect</Note>
				<Note>Idle</Note>
				<Note live>Saved</Note>
			</>
		);
		expect(screen.getAllByRole('alert')).toHaveLength(1);
		expect(screen.getByRole('status')).toHaveTextContent('Saved');
	});

	it('shows a slider value beside it', () => {
		render(<Range aria-label="Blur" readout="4 px" defaultValue={4} />);
		expect(screen.getByRole('slider', { name: 'Blur' })).toHaveValue('4');
		expect(screen.getByText('4 px')).toBeVisible();
		render(<Hidden>in use</Hidden>);
		expect(screen.getByText('in use')).toBeInTheDocument();
	});
});

it('shows a name on hover only while it is cut off', () => {
	render(<Item name="A long name" />);
	const name = screen.getByText('A long name');
	fireEvent.mouseEnter(name);
	expect(name).not.toHaveAttribute('title');
	const width = vi.spyOn(name, 'scrollWidth', 'get').mockReturnValue(200);
	fireEvent.mouseEnter(name);
	expect(name).toHaveAttribute('title', 'A long name');
	width.mockReturnValue(0);
	fireEvent.mouseEnter(name);
	expect(name).not.toHaveAttribute('title');
});

describe('MoreMenu', () => {
	it('opens under its button, runs one action and closes', () => {
		const run = vi.fn();
		render(<MoreMenu name="Widget actions" items={[false, { label: 'Float', onSelect: run }]} />);
		const more = screen.getByRole('button', { name: 'More' });
		fireEvent.click(more);
		expect(screen.getAllByRole('menuitem')).toHaveLength(1);
		fireEvent.click(screen.getByRole('menuitem', { name: 'Float' }));
		expect(run).toHaveBeenCalledOnce();
		expect(screen.queryByRole('menu')).toBeNull();
	});

	it('closes on Escape without the Studio hearing it, or on a press outside', () => {
		const studio = vi.fn();
		window.addEventListener('keydown', studio);
		render(
			<MoreMenu name="Actions" items={[{ label: 'Remove', danger: true, onSelect: vi.fn() }]} />
		);
		const more = screen.getByRole('button', { name: 'More' });
		fireEvent.click(more);
		fireEvent.keyDown(screen.getByRole('menu', { name: 'Actions' }), { key: 'Escape' });
		expect(screen.queryByRole('menu')).toBeNull();
		expect(studio).not.toHaveBeenCalled();
		window.removeEventListener('keydown', studio);
		fireEvent.click(more);
		fireEvent.click(document.querySelector('.st-backdrop')!);
		expect(screen.queryByRole('menu')).toBeNull();
	});
});

describe('dragging a number by its name', () => {
	const change = vi.fn();
	const drag = (name: string, clientX: number, keys = {}) => {
		const el = screen.getByText(name);
		el.setPointerCapture = () => undefined;
		fireEvent.pointerDown(el, { button: 0, clientX: 0 });
		fireEvent.pointerMove(el, { clientX, ...keys });
		fireEvent.pointerUp(el);
		const followed = fireEvent.click(el);
		return [change.mock.lastCall?.[0], followed];
	};
	beforeEach(() => change.mockReset());

	it('steps by the field, ten times with Shift, and stops at its limits', () => {
		render(
			<Field label="Gap">
				<Input
					type="number"
					min="0"
					max="60"
					step="2"
					defaultValue={8}
					onInput={(e) => change(e.currentTarget.value)}
				/>
			</Field>
		);
		expect(drag('Gap', 12)).toEqual(['14', false]);
		expect(drag('Gap', -4, { shiftKey: true })).toEqual(['0', false]);
		expect(drag('Gap', 4000)).toEqual(['60', false]);
	});

	it('starts from the default when empty, and leaves a click and other fields alone', () => {
		render(
			<>
				<InsetInput
					label="w"
					aria-label="w"
					type="number"
					placeholder="40"
					onInput={(e) => change(e.currentTarget.value)}
				/>
				<Field label="Name">
					<Input onInput={(e) => change(e.currentTarget.value)} />
				</Field>
			</>
		);
		expect(drag('w', 2)).toEqual([undefined, true]);
		expect(drag('Name', 40)).toEqual([undefined, true]);
		expect(drag('w', 40)).toEqual(['50', false]);
		const w = screen.getByText('w');
		fireEvent.pointerDown(w, { button: 0, clientX: 0 });
		fireEvent.pointerCancel(w);
		fireEvent.pointerMove(w, { clientX: 400 });
		expect(change).toHaveBeenCalledOnce();
	});
});

it('keeps a half-typed number until focus leaves, unless the value changes elsewhere', () => {
	const onBlur = vi.fn();
	const at = (value: number) => (
		<Input type="number" aria-label="n" {...{ value, onBlur }} readOnly />
	);
	const view = render(at(120));
	const field = screen.getByLabelText<HTMLInputElement>('n');
	const type = (value: string) => fireEvent.input(field, { target: { value } });
	field.focus();
	type('');
	expect(field.value).toBe('');
	type('1.50');
	view.rerender(at(1.5));
	expect(field.value).toBe('1.50');
	view.rerender(at(7)); // an undo, for one
	expect(field.value).toBe('7');
	type('');
	fireEvent.blur(field);
	expect(field.value).toBe('7');
	expect(onBlur).toHaveBeenCalledOnce();
});
