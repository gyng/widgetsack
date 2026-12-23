import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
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

it('titles a row only from plain text, which is what can be cut off', () => {
	render(<Item name={<b>Bold</b>} meta={<i>note</i>} />);
	expect(screen.getByText('Bold').parentElement).not.toHaveAttribute('title');
	expect(screen.getByText('note').parentElement).not.toHaveAttribute('title');
});
