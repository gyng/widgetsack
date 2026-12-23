import { useState, type ReactNode } from 'react';
import type { LayoutNode } from '../../core/layoutTree';
import { toYaml } from '../../core/yaml';
import { Action, Actions, Note, TextArea } from '../kit';
import type { OnOp } from './fields';
import Part from './Part';
import type { useNodeJson } from './useNodeJson';

export type Code = {
	node: LayoutNode | null;
	json: ReturnType<typeof useNodeJson>;
	onCopy?: (text: string) => void;
	onOp: OnOp;
};

/** The selection as text: JSON to edit, YAML to read. */
export default function CodeSection({ code, children }: { code: Code; children?: ReactNode }) {
	const { node, json, onCopy } = code;
	const [format, setFormat] = useState<'JSON' | 'YAML'>('JSON');
	if (!node && !children) return null;
	return (
		<Part title="Code">
			{children}
			{node && (
				<>
					<div className="st-code-bar" role="group" aria-label="Format">
						{(['JSON', 'YAML'] as const).map((name) => (
							<Action
								key={name}
								tone="quiet"
								aria-pressed={format === name}
								onClick={() => setFormat(name)}
							>
								{name}
							</Action>
						))}
						<Action
							tone="quiet"
							onClick={() => onCopy?.(format === 'JSON' ? json.text : toYaml(node))}
						>
							Copy
						</Action>
					</div>
					{format === 'JSON' ? (
						<>
							<TextArea
								code
								rows={12}
								aria-label="Node JSON"
								aria-invalid={!!json.error}
								value={json.text}
								onChange={(e) => json.setText(e.currentTarget.value)}
							/>
							{json.error && <Note tone="error">{json.error}</Note>}
							{json.changed && (
								<Actions>
									<Action onClick={json.apply}>Apply</Action>
									<Action tone="quiet" onClick={json.revert}>
										Revert
									</Action>
								</Actions>
							)}
						</>
					) : (
						<TextArea
							code
							readOnly
							rows={12}
							aria-label="Node YAML (read-only)"
							value={toYaml(node)}
						/>
					)}
				</>
			)}
		</Part>
	);
}
