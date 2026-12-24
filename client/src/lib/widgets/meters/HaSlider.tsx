import type { ComponentProps } from 'react';
import { useHeldSlider } from './useHeldSlider';

/** A range input that calls Home Assistant once per drag. */
export default function HaSlider({
	value,
	onCommit,
	...rest
}: Omit<ComponentProps<'input'>, 'value'> & {
	value: number;
	onCommit: (value: number) => void;
}) {
	return <input type="range" {...rest} {...useHeldSlider(value, onCommit).inputProps} />;
}
