// Puts a release's version, date and links on the page. Used by .github/workflows/site.yml:
//   gh release view --json tagName,publishedAt,assets | node site/stamp.mjs site/index.html
import { readFileSync, writeFileSync } from 'node:fs';

const file = process.argv[2];
const { tagName, publishedAt, assets } = JSON.parse(readFileSync(0, 'utf8'));
if (!/^v\d+\.\d+\.\d+$/.test(tagName)) throw new Error(`Not a release tag: ${tagName}`);
const installer = assets.find(({ name }) => name.endsWith('-setup.exe'));
if (!installer) throw new Error(`${tagName} has no installer`);
const mac = assets.find(({ name }) => name.endsWith('.dmg')); // built by hand, so it may come later
const date = new Date(publishedAt);
const day = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

let page = readFileSync(file, 'utf8');
const put = (pattern, text) => {
	if (!pattern.test(page)) throw new Error(`The page has no ${pattern}`);
	page = page.replace(pattern, (_, before, after) => before + text + after);
};
const repo = 'https://github.com/gyng/widgetsack';
put(
	/(<span id="release">).*?(<\/span>)/,
	`<a href="${repo}/releases/tag/${tagName}">Version ${tagName.slice(1)}</a>, <time datetime="${date.toISOString().slice(0, 10)}">${day}</time>`
);
put(/(id="changes" href=")[^"]*(")/, `${repo}/blob/${tagName}/CHANGELOG.md`);
put(/(id="download" href=")[^"]*(")/, installer.url);
if (mac) put(/(id="download-mac" href=")[^"]*(")/, mac.url);
put(/("@type": "SoftwareApplication",\n)()/, `\t"softwareVersion": "${tagName.slice(1)}",\n\t"dateModified": "${date.toISOString().slice(0, 10)}",\n`);
writeFileSync(file, page);
console.log(`${tagName}, ${day}: ${installer.url} ${mac?.url ?? '(no Mac download)'}`);
