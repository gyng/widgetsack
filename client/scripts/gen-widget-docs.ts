// Generate (or validate) the committed docs/ reference files from the code that defines them
// (the single source of truth):
//   docs/widgets.md     — every shipped widget type + its config schema (the widget registry)
//   docs/templating.md  — the formula/template language (helper fns, formats, expr fields)
//   docs/theming.md     — the theming system (token vocabulary, cascade, scoping)
//   docs/effects.md     — how to write a theme's GPU effect
//   npm run gen:docs    — (re)write the files
//   npm run check:docs  — exit non-zero if any committed file is stale (for CI / pre-commit)
// Importing core/widget registers the built-in (shipped) metas; registerBuiltinPlugins() adds the
// plugin-registered types (nowplaying, assistant, transcribe, weather, rss, ticker, agenda, airquality,
// sunmoon, ha.*). Their metas are plain data inside each plugin module, and those modules import
// cleanly under vite-node (nothing touches browser globals at module scope), so the reference covers
// the COMPLETE registry — the same set the studio's "Copy widget reference" button produces.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fieldsMissingHelp, listMetas } from '../src/lib/core/widget';
import { pluginLoadErrors, registerBuiltinPlugins } from '../src/lib/widgets/plugins/index';
import { widgetReferenceMarkdown } from '../src/lib/core/widgetDocs';
import { templatingReferenceMarkdown } from '../src/lib/core/templatingDocs';
import { themingReferenceMarkdown } from '../src/lib/core/themingDocs';
import { effectGuideMarkdown } from '../src/lib/core/effectDocs';

const check = process.argv.includes('--check');
registerBuiltinPlugins();
// A plugin whose registration threw would silently drop its widget types from the reference.
const loadErrors = pluginLoadErrors();
if (loadErrors.length) {
	for (const e of loadErrors) console.error(`✗ plugin "${e.id}" failed to register: ${e.error}`);
	process.exit(1);
}
const metas = listMetas();
// Help lint: every config field of every shipped widget must carry `help` — a field without it
// renders unexplained in the Inspector and as an empty description cell in docs/widgets.md.
const noHelp = fieldsMissingHelp(metas);
if (noHelp.length) {
	console.error(`✗ ${noHelp.length} config field(s) have no help text: ${noHelp.join(', ')}`);
	process.exit(1);
}
// Compare line-ending-insensitively so a CRLF checkout (git autocrlf) doesn't read as stale.
const norm = (s: string): string => s.replace(/\r\n/g, '\n');

const docs: { rel: string; md: string; label: string }[] = [
	{
		rel: '../../docs/widgets.md',
		md: widgetReferenceMarkdown(
			metas,
			new Set(
				readdirSync(fileURLToPath(new URL('../../docs/img/widgets', import.meta.url))).map((name) =>
					name.replace(/\.png$/, '')
				)
			)
		),
		label: `${metas.length} widgets (built-in + plugin)`
	},
	{
		rel: '../../docs/templating.md',
		md: templatingReferenceMarkdown(metas),
		label: 'templating language'
	},
	{
		rel: '../../docs/theming.md',
		md: themingReferenceMarkdown(),
		label: 'theming system'
	},
	{
		rel: '../../docs/effects.md',
		md: effectGuideMarkdown(),
		label: 'GPU effects'
	}
];

let stale = false;
for (const doc of docs) {
	const out = fileURLToPath(new URL(doc.rel, import.meta.url));
	if (check) {
		const current = existsSync(out) ? readFileSync(out, 'utf8') : '';
		if (norm(current) !== norm(doc.md)) {
			console.error(
				`✗ ${doc.rel.replace('../../', '')} is out of date.\n` +
					'  Run "npm run gen:docs" (in client/) and commit the result.'
			);
			stale = true;
		} else {
			console.log(`✓ ${doc.rel.replace('../../', '')} is up to date (${doc.label}).`);
		}
	} else {
		mkdirSync(dirname(out), { recursive: true });
		writeFileSync(out, doc.md);
		console.log(`wrote ${out} (${doc.label})`);
	}
}

if (check && stale) process.exit(1);

// Pictures: every one a guide shows exists, and the README's and showcase's are all shown somewhere.
const repo = fileURLToPath(new URL('../../', import.meta.url));
const pages = [
	'README.md',
	...readdirSync(`${repo}docs`)
		.filter((name) => name.endsWith('.md'))
		.map((name) => `docs/${name}`)
];
const shown = new Set(
	pages.flatMap((page) =>
		[
			...readFileSync(repo + page, 'utf8').matchAll(
				/[("\s]([\w./-]+\.(?:png|webp|svg|jpg))(?=[)"\s])/g
			)
		].map(([, src]) => normalize(`${dirname(page)}/${src}`).replaceAll('\\', '/'))
	)
);
const missing = [...shown].filter((src) => !existsSync(repo + src));
const unused = ['docs/img/readme', 'docs/img/showcase'].flatMap((dir) =>
	readdirSync(repo + dir)
		.map((name) => `${dir}/${name}`)
		.filter((src) => !shown.has(src))
);
if (missing.length) console.error(`✗ missing pictures: ${missing.join(', ')}`);
if (unused.length) console.error(`✗ pictures no guide shows: ${unused.join(', ')}`);
if (check && missing.length + unused.length) process.exit(1);
console.log(`✓ ${shown.size} pictures`);
