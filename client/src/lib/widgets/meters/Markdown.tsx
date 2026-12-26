// A model's reply with its formatting. Only text: no links, pictures or HTML from the model.
import { useMemo } from 'react';
import { parseMarkdown, type Inline } from '../../core/markdown';

const spans = (parts: Inline[]) =>
	parts.map(({ text, style: Tag }, i) => (Tag ? <Tag key={i}>{text}</Tag> : text));

export default function Markdown({ children }: { children: string }) {
	const blocks = useMemo(() => parseMarkdown(children), [children]);
	return blocks.map((block, i) => {
		switch (block.kind) {
			case 'code':
				return (
					<pre key={i}>
						<code>{block.code}</code>
					</pre>
				);
			case 'heading':
				return (
					<p key={i}>
						<strong>{spans(block.text)}</strong>
					</p>
				);
			case 'list': {
				const items = block.items.map((item, n) => <li key={n}>{spans(item)}</li>);
				return block.ordered ? (
					<ol key={i} start={block.start}>
						{items}
					</ol>
				) : (
					<ul key={i}>{items}</ul>
				);
			}
			default:
				return <p key={i}>{spans(block.text)}</p>;
		}
	});
}
