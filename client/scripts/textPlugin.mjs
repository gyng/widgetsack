// @ts-nocheck The parser's tree has no types of its own.
// Makes the app's English text translatable without marking it by hand. A Vite plugin puts each text through
// `t` (src/lib/core/i18n.ts), and `npm run check:text` lists the same texts, so nothing that a build
// translates is missing from a language's file. The source stays plain English, which is also the key.
//
// What counts as text:
// - words in JSX, together with what stands between them: `Hello <b>{name}</b>!` is `Hello {0}!`;
// - strings in attributes that people read (`ATTRIBUTES`), and in properties that hold such text (`PROPERTIES`);
// - any other string that reads like a phrase: it starts with a capital and has a space;
// - the options of a setting, which are shown through `t` and saved in English;
// - what the source itself passes to `t`, for a single word that is none of these.
import { parseSync } from 'vite';

const ATTRIBUTES = new Set(
	'title label help placeholder aria-label alt meta note hint description text empty action noun'.split(
		' '
	)
);
const PROPERTIES = new Set(
	'label help description details title hint placeholder message short'.split(' ')
);
/** Files where more properties hold text, or all those of a constant. */
const MORE_PROPERTIES = {
	'core/designPresets.ts': ['name'],
	'core/errorText.ts': ['ERRORS'],
	'core/moon.ts': ['name'],
	'core/nodeName.ts': ['KIND_NAME'],
	'core/sensorNames.ts': ['NAMES', 'DISK', 'SUBJECTS'],
	'core/starterPack.ts': ['name'],
	'core/templates.ts': ['name'],
	'core/themeOptions.ts': ['name'],
	'core/welcome.ts': ['name'],
	'core/widgetContext.ts': ['row', 'col', 'grid'],
	'core/widgetPresentation.ts': ['name'],
	'plugins/agenda.ts': ['name'],
	'plugins/index.ts': ['name'],
	'plugins/stocks.ts': ['name'],
	'plugins/weather.ts': ['name'],
	'properties/ReadingsEditor.tsx': [
		'number',
		'bar',
		'graph',
		'percent',
		'rate',
		'bytes',
		'duration'
	],
	'pages/InboxPage.tsx': ['name', 'action', 'busy'],
	'studio/ModeChoice.tsx': ['name'],
	'canvas/ContextMenu.tsx': ['row', 'col', 'grid'],
	'widgets/BackgroundPanel.tsx': [
		'color',
		'image',
		'video',
		'cover',
		'contain',
		'fill',
		'center',
		'tile'
	],
	'widgets/ControlsPanel.tsx': ['edit', 'selection', 'view', 'navigation', 'file', 'widget'],
	'widgets/Inspector.tsx': ['row', 'col', 'grid'],
	'widgets/LogPanel.tsx': ['trace', 'debug', 'info', 'warn', 'error'],
	'widgets/PreviewSample.tsx': ['name'],
	'widgets/UsageProvidersEditor.tsx': ['session', 'week', 'tokens', 'credits', 'graph'],
	'meters/HaBinarySensor.tsx': ['CLASS_WORDS'],
	'plugins/LlmSettings.tsx': ['starting', 'recording', 'processing'],
	'widgets/LayoutSwitcher.tsx': ['name'],
	'widgets/MultiInspector.tsx': ['text']
};
/** Words that mean something else in one file than in the others. Other languages have two words there. */
const MEANINGS = {
	'core/airQuality.ts': { Moderate: 'air' },
	'core/fontFace.ts': { Light: 'font weight', Medium: 'font weight' },
	'core/gpu.ts': { Clock: 'speed' },
	'core/sensorNames.ts': { Download: 'amount', used: 'share of a disk' },
	'core/weather.ts': { Clear: 'weather' },
	'meters/AiUsage.tsx': { left: 'remaining', Left: 'remaining' },
	'meters/Countdown.tsx': { Work: 'timer' },
	'meters/HaBinarySensor.tsx': {
		Clear: 'nothing detected',
		Home: 'person',
		Low: 'battery',
		Off: 'device',
		On: 'device',
		Open: 'state'
	},
	'meters/HaCover.tsx': { Cover: 'blind' },
	'meters/HaFan.tsx': { On: 'device', Off: 'device' },
	'meters/HaInput.tsx': { On: 'device', Off: 'device' },
	'meters/HaLight.tsx': { Light: 'lamp', On: 'device', Off: 'device' },
	'meters/HaSwitch.tsx': { On: 'device', Off: 'device' },
	'properties/AppearanceFields.tsx': { Clear: 'glass' },
	'studio/Frame.tsx': { Fit: 'zoom' },
	'widgets/UsageItemSettingsEditor.tsx': { left: 'remaining' },
	'widgets/WidgetCatalog.tsx': { Saved: 'widgets' },
	'widgets/themeTokens.ts': { muted: 'color' }
};
/** For agents and authors of code, who get it in English. */
const ENGLISH =
	/\.test\.|\.d\.ts$|testHub|devMock|monitorInputs|builtinThemes|earlierWidgets|bundledFonts|studioVerification|studioTheme|catalogGroups|useAgentStudio|inboxActions|formula\/|core\/(llm|calendar(Feed|Dates|Processor)|aiUsage|templateFns|studioCatalog|\w*Docs|\w*Guide|customHtmlApi|studioOps|studioOutline|studioMenuBar)\.ts|\/llm\/|bridge\/contract|cssEditor|shaderEditor/;
/** What components call their own helpers that take the text of a control. */
const HELPERS = new Set(
	'act cell choice does field list number opItem option text to track'.split(' ')
);
/** What the tables of a widget's settings are written with: key, label, … */
const FIELD_HELPERS = new Set(['num', 'text', 'color', 'expr']);
/** Attributes that hold no text. */
const UNREAD = /^(className|style|id|d|viewBox|type|href|src|key|role|value|transform)$|^data-/;
/** Properties whose options are saved in English, and shown through `t`. */
const SHOWN_LATER = new Set(['options', 'category', 'group']);
const oneWord = (text) => /^\p{Lu}\p{Ll}+…?$/u.test(text) && text !== 'None';
/** Calls whose text nobody reads. */
const SILENT =
	/^(console\.|invoke$|.*\.(querySelector(All)?|includes|startsWith|endsWith|indexOf|split|test|match|closest|setAttribute|getItem|setItem|dispatchEvent)$)/;

/** The path of a drawing, not words. */
const DRAWING = /^M-?[\d.]+[ ,-]?[\d.]/;
/** An address, a file, an id, or a sample of code. */
const CODE = /^\S*[./:<=]\S*$|^[{]"|^:root|^color:|^0x/;
const wordy = (text) => /\p{L}{2}/u.test(text.replace(/\{\d+\}/g, '')) && !CODE.test(text);
const phrase = (text) =>
	/^\p{Lu}[^_<>=;]* [^_<>=;]*$/u.test(text) &&
	wordy(text) &&
	!DRAWING.test(text) &&
	!text.includes(':root');
/** An option of plain words, not a code. */
export const plain = (option) =>
	typeof option === 'string' && /^[A-Za-z][a-z]+( [A-Za-z]+)*$/.test(option);
const named = (node) =>
	node?.type === 'Identifier'
		? node.name
		: node?.type === 'MemberExpression'
			? `${named(node.object)}.${named(node.property)}`
			: '';

/** What React shows of the text between two tags. */
function shown(raw) {
	const lines = raw.split(/\r?\n/);
	return lines
		.map((line, i) => {
			let text = line.replace(/\t/g, ' ');
			if (i > 0) text = text.trimStart();
			if (i < lines.length - 1) text = text.trimEnd();
			return text;
		})
		.filter(Boolean)
		.join(' ');
}
const ENTITIES = { nbsp: '\u00a0', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decoded = (text) => text.replace(/&(\w+);/g, (all, name) => ENTITIES[name] ?? all);

/** Something small that stands inside a sentence, unlike a control or a list. */
const simple = (node) =>
	['Identifier', 'MemberExpression', 'CallExpression', 'TemplateLiteral', 'Literal'].includes(
		node.type
	) ||
	(node.type === 'ConditionalExpression' && simple(node.consequent) && simple(node.alternate)) ||
	(node.type === 'LogicalExpression' && simple(node.right) && node.operator === '??') ||
	node.type === 'BinaryExpression' ||
	(['ChainExpression', 'TSNonNullExpression', 'ParenthesizedExpression'].includes(node.type) &&
		simple(node.expression));

/**
 * The texts of a source file, and the changes that send them through `t`.
 * @param {string} file its path below `src/lib`, with slashes
 * @param {string} source
 */
export function textsOf(file, source) {
	/** @type {{ text: string, at: number }[]} */
	const texts = [];
	/** @type {{ start: number, end: number, to: string }[]} */
	const edits = [];
	const { program, errors } = parseSync(file, source, {
		lang: file.endsWith('x') ? 'tsx' : 'ts'
	});
	if (errors.length) throw new Error(`${file}: ${errors[0].message}`);
	const more = Object.entries(MORE_PROPERTIES).flatMap(([end, names]) =>
		file.endsWith(end) ? names : []
	);
	const put = (start, end, to) => {
		// Lines keep their numbers.
		edits.push({
			start,
			end,
			to: to + '\n'.repeat(source.slice(start, end).split('\n').length - 1)
		});
	};
	const meanings = Object.entries(MEANINGS).find(([end]) => file.endsWith(end))?.[1] ?? {};
	const found = (word, at) => {
		const text = Object.hasOwn(meanings, word) ? `${word} ## ${meanings[word]}` : word;
		texts.push({ text, at });
		return JSON.stringify(text);
	};

	const english = ENGLISH.test(file);
	/** A string or template on its own. */
	const string = (node, parent) => {
		if (node.type === 'Literal') {
			const call = `__t(${found(node.value, node.start)})`;
			put(node.start, node.end, parent.type === 'JSXAttribute' ? `{${call}}` : call);
			return;
		}
		const text = node.quasis
			.map((part, i) => part.value.cooked + (i < node.expressions.length ? `{${i}}` : ''))
			.join('');
		if (!node.expressions.length)
			return put(node.start, node.end, `__t(${found(text, node.start)})`);
		let from = node.start;
		let before = `__t(${found(text, node.start)}, `;
		for (const expression of node.expressions) {
			put(from, expression.start, before);
			from = expression.end;
			before = ', ';
		}
		put(from, node.end, ')');
	};

	const inSentence = new Set();

	/** The children of a tag: runs of words with what stands between them. */
	const children = (nodes) => {
		if (english) return;
		let run = [];
		const flush = () => {
			// What is at the ends and isn't part of the sentence.
			const outside = (node) =>
				node.type !== 'JSXText' &&
				!(node.type === 'JSXExpressionContainer' && simple(node.expression));
			while (run.length && outside(run[0])) run.shift();
			while (run.length && outside(run.at(-1))) run.pop();
			const words = run;
			run = [];
			let text = '';
			const parts = [];
			for (const node of words) {
				if (node.type === 'JSXText') text += decoded(shown(node.value));
				else if (node.type === 'JSXExpressionContainer' && node.expression.type === 'Literal') {
					text += String(node.expression.value);
					inSentence.add(node.expression);
				} else {
					text += `{${parts.length}}`;
					parts.push(node);
				}
			}
			if (!wordy(text)) return;
			const trimmed = text.trim();
			const lead = text.startsWith(' ') ? '{" "}' : '';
			const tail = text.endsWith(' ') ? '{" "}' : '';
			const [first, last] = [words[0].start, words.at(-1).end];
			const at = words[0].start + (words[0].type === 'JSXText' ? words[0].value.search(/\S|$/) : 0);
			if (!parts.length) return put(first, last, `${lead}{__t(${found(trimmed, at)})}${tail}`);
			let from = first;
			let before = `${lead}{__tx(${found(trimmed, at)}, `;
			for (const part of parts) {
				const inner = part.type === 'JSXExpressionContainer' ? part.expression : part;
				put(from, inner.start, before);
				from = inner.end;
				before = ', ';
			}
			put(from, last, `)}${tail}`);
		};
		for (const node of nodes) {
			if (node.type === 'JSXExpressionContainer' && node.expression.type === 'JSXEmptyExpression')
				flush();
			else run.push(node);
		}
		flush();
	};
	const component = file.endsWith('x');
	const helper = (call) => call.type === 'CallExpression' && HELPERS.has(call.callee.name);
	const walk = (node, parent, read) => {
		if (!node || typeof node !== 'object') return;
		if (Array.isArray(node)) {
			for (const child of node) walk(child, parent, read);
			return;
		}
		if (!node.type || /^(TS(?!As|NonNull|Satisfies)|Import|Export(All|Specifier))/.test(node.type))
			return;
		if (node.type === 'JSXElement' || node.type === 'JSXFragment') children(node.children);
		const text =
			node.type === 'Literal' && typeof node.value === 'string'
				? node.value
				: node.type === 'TemplateLiteral'
					? node.quasis.map((part) => part.value.cooked).join('{0}')
					: null;
		if (text !== null) {
			if (english || inSentence.has(node)) return;
			if (
				read === true
					? wordy(text)
					: phrase(text) ||
						counts(node) ||
						(component && oneWord(text) && (read || helper(parent))) ||
						(helper(parent) && node.type === 'TemplateLiteral' && /^\p{Lu}/u.test(text))
			)
				string(node, parent);
			// What is inside a template can hold text of its own.
			if (node.type === 'TemplateLiteral') walk(node.expressions, node, false);
			return;
		}
		if (node.type === 'CallExpression' && SILENT.test(named(node.callee))) return;
		if (node.type === 'TaggedTemplateExpression') return;
		if (node.type === 'CallExpression' && named(node.callee) === 't') {
			const [word] = node.arguments;
			if (word?.type === 'Literal') put(word.start, word.end, found(word.value, word.start));
			walk(node.arguments.slice(1), node, false);
			return;
		}
		if (node.type === 'CallExpression' && FIELD_HELPERS.has(named(node.callee)) && !component) {
			const label = node.arguments[1];
			if (typeof label?.value === 'string' && !english) string(label, node);
			walk(node.arguments.slice(2), node, false);
			return;
		}
		if (node.type === 'Property' && !english && SHOWN_LATER.has(node.key.name)) {
			const values = node.value.type === 'ArrayExpression' ? node.value.elements : [node.value];
			for (const value of values)
				if (value?.type === 'Literal' && plain(value.value)) found(value.value, value.start);
			if (values.every((value) => value?.type === 'Literal')) return;
		}
		if (node.type === 'VariableDeclarator' && more.includes(node.id.name)) {
			const made = node.init?.expression ?? node.init;
			// A list is looked up in later.
			if (made?.type === 'ArrayExpression') {
				for (const { value, start } of made.elements) found(value, start);
				return;
			}
			if (made?.type === 'ObjectExpression') {
				for (const property of made.properties) walk(property.value, property, true);
				return;
			}
		}
		for (const name in node) {
			if (['type', 'start', 'end', 'loc', 'range', 'parent'].includes(name)) continue;
			const child = node[name];
			if (!child || typeof child !== 'object') continue;
			let next = false;
			if (node.type === 'JSXAttribute') {
				if (name === 'name' || UNREAD.test(node.name.name ?? '')) continue;
				next = ATTRIBUTES.has(node.name.name) || /label$/i.test(node.name.name);
			} else if (node.type === 'JSXExpressionContainer')
				// A child of a tag is read; the value of an attribute, only of some.
				next = parent?.type === 'JSXAttribute' ? read : true;
			else if (node.type === 'Property') {
				if (name === 'key') continue;
				const property = node.key.name ?? node.key.value;
				next = PROPERTIES.has(property) || more.includes(property);
			} else if (node.type === 'ConditionalExpression' || node.type === 'LogicalExpression')
				next = name !== 'test' && name !== 'left' && (read || (component && name));
			else if (/^(Parenthesized|TSAs|TSNonNull|TSSatisfies|Chain)/.test(node.type)) next = read;
			else if (node.type === 'ArrayExpression') next = read;
			else if (node.type === 'AssignmentPattern')
				next =
					name === 'right' && /^(placeholder|state|action)$|label$/i.test(node.left.name ?? '');
			else if (node.type === 'SwitchCase' && name === 'test') continue;
			else if (node.type === 'MemberExpression' && name === 'property') continue;
			else if (node.type === 'BinaryExpression' && node.operator !== '+') continue;
			walk(child, node, next);
		}
	};
	walk(program.body, program, false);
	return { texts, edits };
}

/** `${n} widget${n === 1 ? '' : 's'}`. A language's file has a form for each kind of number instead. */
const counts = (node) =>
	!!node.expressions?.some(
		(part) =>
			part.type === 'ConditionalExpression' &&
			part.consequent.value === '' &&
			part.alternate.value === 's'
	);

/** The changed source, or null when there is nothing to translate in it. */
export function translated(file, source, module) {
	const { edits } = textsOf(file, source);
	if (!edits.length) return null;
	let out = '';
	let at = 0;
	for (const { start, end, to } of edits.sort((a, b) => a.start - b.start || a.end - b.end)) {
		if (start < at)
			throw new Error(`${file}: two changes in one place, at ${source.slice(start, end)}`);
		out += source.slice(at, start) + to;
		at = end;
	}
	return `import { t as __t, tx as __tx } from ${JSON.stringify(module)};${out}${source.slice(at)}`;
}

export default function textPlugin() {
	const root = new URL('../src/', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
	return {
		name: 'translatable-text',
		enforce: 'pre',
		transform(source, id) {
			const file = id.split('?')[0].replaceAll('\\', '/');
			if (id.includes('?') || !/\.tsx?$/.test(file) || !file.startsWith(root)) return null;
			if (/\/i18n\w*\.tsx?$/.test(file)) return null;
			const code = translated(file.slice(root.length), source, `${root}lib/i18n.tsx`);
			return code && { code, map: null };
		}
	};
}
