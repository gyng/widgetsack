// Every Studio component in every state, for `npm run audit:ui`. Add a specimen here when the kit
// (src/lib/studio/kit.tsx) gains a component or a state.
import { useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/styles.css';
import '../src/fonts.css';
import ColorField from '../src/lib/widgets/ColorField';
import Select from '../src/lib/widgets/Select';
import {
	Action,
	Actions,
	Field,
	Head,
	Input,
	InsetInput,
	Item,
	Label,
	Busy,
	Note,
	Pair,
	Range,
	Section,
	Switch,
	TextArea
} from '../src/lib/studio/kit';

const LONG = 'A name that is much longer than the column it has to fit in';
const noop = () => undefined;

function Specimen({ name, children }: { name: string; children: ReactNode }) {
	return (
		<div className="st" data-shot={`kit-${name}`} style={{ width: 336, padding: 24 }}>
			{children}
		</div>
	);
}

function Color() {
	const [value, setValue] = useState('#77c4d3');
	return <ColorField value={value} placeholder="#ededed" ariaLabel="accent" onChange={setValue} />;
}

const FONTS = [
	{ value: 'geist', label: 'Geist' },
	{ value: 'long', label: LONG, hint: 'default' }
];

function Kit() {
	return (
		<main
			style={{
				display: 'grid',
				gridTemplateColumns: 'repeat(3, 336px)',
				gap: 16,
				alignItems: 'start',
				background: 'var(--ui-bg)'
			}}
		>
			<Specimen name="actions">
				<Actions>
					<Action>Normal</Action>
					<Action tone="quiet">Quiet</Action>
					<Action tone="danger">Remove</Action>
					<Action tone="primary">Save</Action>
				</Actions>
				<Actions>
					<Action disabled>Normal</Action>
					<Action tone="quiet" disabled>
						Quiet
					</Action>
					<Action tone="danger" disabled>
						Remove
					</Action>
					<Action tone="primary" disabled>
						Save
					</Action>
				</Actions>
				<Actions>
					<Action aria-pressed="true">Pressed</Action>
					<Action tone="quiet" aria-pressed="false">
						Not pressed
					</Action>
				</Actions>
			</Specimen>
			<Specimen name="headings">
				<Head title="Layout">
					<Action>Add</Action>
				</Head>
				<Head title={LONG}>
					<Action tone="quiet">Done</Action>
				</Head>
				<Label>Meters</Label>
				<Note>Rows, columns and grids line widgets up.</Note>
				<Busy>Connecting to the server…</Busy>
				<Note tone="ok">Connected.</Note>
				<Note tone="error">Could not reach the server.</Note>
			</Specimen>
			<Specimen name="rows">
				<Item name="Network" />
				<Item name="Clock" meta="cpu.total" />
				<Item name="System monitor" on actions={<Action tone="quiet">More</Action>} />
				<Item name={LONG} meta="Not connected" />
				<Item name="Quiet row" quiet />
				<Item name="Nested row" indent={1} />
			</Specimen>
			<Specimen name="fields">
				<Field label="Label">
					<Input defaultValue="CPU" />
				</Field>
				<Field label="Empty">
					<Input placeholder="expression" />
				</Field>
				<Field label="Changed" dirty>
					<Input defaultValue="100" />
				</Field>
				<Field label="Invalid">
					<Input defaultValue="abc" aria-invalid="true" />
				</Field>
				<Field label="Off">
					<Input defaultValue="0" disabled />
				</Field>
				<Field label="Address" help="Starts with http or https.">
					<Input defaultValue="http://homeassistant.local:8123" />
				</Field>
			</Specimen>
			<Specimen name="choices">
				<Field label="Font">
					<Select ariaLabel="Font" value="geist" options={FONTS} onChange={noop} />
				</Field>
				<Field label="Long">
					<Select ariaLabel="Long" value="long" options={FONTS} onChange={noop} />
				</Field>
				<Field label="Search">
					<Select ariaLabel="Search" value="geist" options={FONTS} onChange={noop} searchable />
				</Field>
				<Field label="On">
					<Switch defaultChecked />
				</Field>
				<Field label="Off">
					<Switch />
				</Field>
				<Field label="On, disabled">
					<Switch defaultChecked disabled />
				</Field>
				<Field label="Opacity">
					<Range aria-label="Opacity" min={0} max={100} defaultValue={60} readout="60%" />
				</Field>
				<Field label="Accent">
					<Color />
				</Field>
			</Specimen>
			<Specimen name="sections">
				<Section title="Position" defaultOpen>
					<Pair>
						<InsetInput label="x" defaultValue="400" />
						<InsetInput label="y" defaultValue="24" />
					</Pair>
				</Section>
				<Section title="Appearance" meta="2">
					{null}
				</Section>
				<Section title="Code" defaultOpen>
					<TextArea aria-label="Code" code rows={4} defaultValue={'{\n  "label": "CPU"\n}'} />
				</Section>
			</Specimen>
		</main>
	);
}

createRoot(document.getElementById('root')!).render(<Kit />);
requestAnimationFrame(() =>
	requestAnimationFrame(() => document.body.setAttribute('data-ready', 'true'))
);
