// The small part of Markdown that AI models answer with, as plain data. Pure.
export type Inline = { text: string; style?: 'strong' | 'em' | 'code' };
export type Block =
	| { kind: 'p' | 'heading'; text: Inline[] }
	| { kind: 'list'; ordered: boolean; start: number; items: Inline[][] }
	| { kind: 'code'; code: string };

const SPAN = /`([^`]+)`|\*\*(?=\S)(.+?)\*\*|(?<![\w*])\*(?=[^\s*])([^*]+?)\*(?![\w*])/g;
const LINK = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;

export function parseInline(source: string): Inline[] {
	const out: Inline[] = [];
	const plain = (text: string) => {
		// The address stays readable: a widget doesn't open what a model wrote.
		const shown = text.replace(LINK, (_, label: string, url: string) =>
			label === url ? url : `${label} (${url})`
		);
		if (shown) out.push({ text: shown });
	};
	let at = 0;
	for (const match of source.matchAll(SPAN)) {
		plain(source.slice(at, match.index));
		if (match[1]) out.push({ text: match[1], style: 'code' });
		else if (match[2]) out.push({ text: match[2], style: 'strong' });
		else out.push({ text: match[3], style: 'em' });
		at = match.index + match[0].length;
	}
	plain(source.slice(at));
	return out;
}

const FENCE = /^\s*```/;
const HEADING = /^#{1,6}\s+(.*?)\s*#*$/;
const ITEM = /^\s*(?:[-*+]|(\d{1,9})[.)])\s+(.*)$/;

/** A reply that is still arriving parses too: an open code block runs to the end. */
export function parseMarkdown(source: string): Block[] {
	const blocks: Block[] = [];
	const lines = source.split(/\r?\n/);
	let paragraph: string[] = [];
	const flush = () => {
		if (paragraph.length) blocks.push({ kind: 'p', text: parseInline(paragraph.join('\n')) });
		paragraph = [];
	};
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		if (FENCE.test(line)) {
			flush();
			const code: string[] = [];
			while (++i < lines.length && !FENCE.test(lines[i])) code.push(lines[i]);
			blocks.push({ kind: 'code', code: code.join('\n') });
			continue;
		}
		const heading = HEADING.exec(line);
		if (heading) {
			flush();
			blocks.push({ kind: 'heading', text: parseInline(heading[1]) });
			continue;
		}
		const item = ITEM.exec(line);
		if (item) {
			flush();
			const ordered = item[1] !== undefined;
			const last = blocks.at(-1);
			const text = parseInline(item[2]);
			if (last?.kind === 'list' && last.ordered === ordered) last.items.push(text);
			else blocks.push({ kind: 'list', ordered, start: Number(item[1] ?? 1), items: [text] });
			continue;
		}
		if (line.trim()) paragraph.push(line);
		else flush();
	}
	flush();
	return blocks;
}
