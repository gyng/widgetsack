import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { trayRegistry } from '../tray/useTrayItem';
import ButtonHost from './ButtonHost';

const listed = () => {
	let items: unknown;
	trayRegistry.connect((now) => (items = now))();
	return items;
};
afterEach(cleanup);

describe('ButtonHost', () => {
	const actions = [{ domain: 'light', service: 'toggle' }];

	it('runs its actions from the tray menu when asked to be there', () => {
		const onControl = vi.fn();
		const button = { label: 'Lights', actions, widgetInstanceId: 'b1', onControl };
		const { rerender, unmount } = render(<ButtonHost {...button} />);
		expect(listed()).toEqual([]);

		rerender(<ButtonHost {...button} tray />);
		expect(listed()).toEqual([{ id: 'button:b1', label: 'Lights' }]);
		trayRegistry.select('button:b1');
		expect(onControl).toHaveBeenCalledWith({
			domain: 'macro',
			service: 'run',
			data: { actions }
		});

		unmount();
		expect(listed()).toEqual([]);
	});

	it('stays out of the menu with nothing to run, and in previews', () => {
		render(<ButtonHost tray />);
		render(<ButtonHost tray previewMode actions={actions} />);
		expect(listed()).toEqual([]);
	});

	it('does nothing without a handler', () => {
		render(<ButtonHost tray actions={actions} />);
		expect(() => trayRegistry.select('button:')).not.toThrow();
	});
});
