// The theme CSS editor: a non-blocking dialog beside the canvas, so a change can be compared with the
// widgets behind it. Focus starts on the name, Tab stays inside, Escape closes (the caller asks before
// it discards edits and returns focus to the control that opened it).
import { useEffect, useRef, useState } from 'react';
import { useFocusTrap } from '../../widgets/canvas/useFocusTrap';
import CssEditor from '../../widgets/CssEditor';
import { Action, Actions, Field, Head, Input } from '../kit';
import { joinEffect, splitEffect } from '../../core/effect';
import EffectEditor, { type EffectEditorProps } from './EffectEditor';
import './ThemeEditorDialog.css';

export type ThemeEditorDialogProps = {
	name: string;
	css: string;
	onName: (name: string) => void;
	onCss: (css: string) => void;
	onSave: () => void;
	onClose: () => void;
} & Pick<EffectEditorProps, 'tryEffect' | 'onPreview'>;

export default function ThemeEditorDialog({
	name,
	css,
	onName,
	onCss,
	onSave,
	onClose,
	tryEffect,
	onPreview
}: ThemeEditorDialogProps) {
	const dialog = useRef<HTMLDivElement>(null);
	const nameField = useRef<HTMLInputElement>(null);
	const [broken, setBroken] = useState(false);
	const parts = splitEffect(css);
	const { onKeyDown } = useFocusTrap(dialog, true);
	// Mounted only while open, so this runs once per opening.
	useEffect(() => nameField.current!.focus(), []);
	return (
		<div
			ref={dialog}
			className="st st-theme-editor"
			role="dialog"
			aria-modal="true"
			aria-label="Theme editor"
			onKeyDown={(e) => {
				if (e.key === 'Escape') {
					// The editor used it to close its suggestions.
					if (e.defaultPrevented) return;
					e.preventDefault();
					e.stopPropagation();
					onClose();
					return;
				}
				onKeyDown(e);
			}}
		>
			<Head title="Edit theme" />
			<Field label="Name">
				<Input
					ref={nameField}
					value={name}
					placeholder="my-theme"
					onChange={(e) => onName(e.currentTarget.value)}
				/>
			</Field>
			<CssEditor
				className="te-css"
				value={parts.css}
				onChange={(next) => onCss(joinEffect(next, parts.source))}
				placeholder={':root {\n\t--np-accent: #77c4d3;\n\t--np-fg: #ffffff;\n}'}
				ariaLabel="theme css"
			/>
			<EffectEditor css={css} onCss={onCss} onBroken={setBroken} {...{ tryEffect, onPreview }} />
			<Actions>
				<Action tone="primary" disabled={broken} onClick={onSave}>
					Save and apply
				</Action>
				<Action tone="quiet" onClick={onClose}>
					Cancel
				</Action>
			</Actions>
		</div>
	);
}
