import { act, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import OpensWhole, { HOLD_MS, useHold } from './OpensWhole';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const releases: (() => void)[] = [];
function Form() {
	const hold = useHold();
	useEffect(() => {
		releases.push(hold());
	}, [hold]);
	return <p>form</p>;
}

it('shows what has nothing to load at once', () => {
	const onShown = vi.fn();
	render(
		<OpensWhole onShown={onShown}>
			<p>form</p>
		</OpensWhole>
	);
	expect(screen.getByText('form')).toBeVisible();
	expect(onShown).toHaveBeenCalledOnce();
});

it('waits until everything inside is there', () => {
	releases.length = 0;
	const onShown = vi.fn();
	render(
		<OpensWhole onShown={onShown}>
			<Form />
			<Form />
		</OpensWhole>
	);
	const [first, second] = releases;
	act(first);
	act(first); // once is enough
	expect(screen.getAllByText('form')[0]).not.toBeVisible();
	expect(onShown).not.toHaveBeenCalled();
	act(second);
	expect(screen.getAllByText('form')[0]).toBeVisible();
	expect(onShown).toHaveBeenCalledOnce();
});

it('does not wait for something that never comes', () => {
	render(
		<OpensWhole>
			<Form />
		</OpensWhole>
	);
	expect(screen.getByText('form')).not.toBeVisible();
	act(() => vi.advanceTimersByTime(HOLD_MS));
	expect(screen.getByText('form')).toBeVisible();
});
