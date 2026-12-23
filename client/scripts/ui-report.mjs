// The page `npm run audit:ui` writes: pictures you can filter, with what was measured on each one.
const escape = (text) =>
	String(text).replace(
		/[&<>"]/g,
		(c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]
	);

const card = ({ group, name, theme, size, file, issues, changed }) => `
<figure data-group="${group}" data-theme="${theme}" data-size="${size}" data-issues="${issues.length}" data-changed="${!!changed}" data-text="${escape(
	[name, ...issues.map((i) => `${i.rule} ${i.what}`)].join(' ').toLowerCase()
)}">
	<a href="${file}" data-before="${changed ? `last/${file}` : ''}"><img loading="lazy" src="${file}" alt="${escape(name)}"></a>
	<figcaption><b>${escape(name)}</b> <span>${[theme, size, changed && 'changed'].filter(Boolean).join(', ')}</span></figcaption>
	${issues.length ? `<ul>${issues.map((i) => `<li><b>${escape(i.rule)}</b> ${escape(i.what)} <span>${escape(i.detail)}${i.count > 1 ? `, and ${i.count - 1} more like it` : ''}</span></li>`).join('')}</ul>` : ''}
</figure>`;

const options = (values) =>
	[...new Set(values)]
		.filter(Boolean)
		.map((v) => `<option>${escape(v)}</option>`)
		.join('');

export const reportPage = (pictures, failures) => `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>widgetsack UI audit</title>
<style>
	:root { color-scheme: dark; }
	* { box-sizing: border-box; }
	body { margin: 0; background: #0c0c0c; color: #ededed; font: 14px/20px Geist, system-ui, sans-serif; }
	header { position: sticky; top: 0; z-index: 1; display: flex; flex-wrap: wrap; gap: 12px 20px; align-items: center; padding: 14px 24px; background: #0c0c0c; border-bottom: 1px solid #262626; }
	h1 { margin: 0 12px 0 0; font-size: 18px; font-weight: 500; }
	select, input[type=search] { height: 32px; padding: 0 8px; border: 1px solid #6b6b6b; border-radius: 5px; background: #0c0c0c; color: inherit; font: inherit; }
	label { display: flex; gap: 8px; align-items: center; }
	output, span { color: #a3a3a3; }
	main { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--card, 420px)), 1fr)); gap: 24px; padding: 24px; align-items: start; }
	main[data-group=widgets] { --card: 240px; }
	figure { margin: 0; min-width: 0; }
	figure[hidden] { display: none; }
	img { display: block; max-width: 100%; border: 1px solid #262626; }
	figcaption { margin-top: 8px; }
	b { font-weight: 500; }
	ul { margin: 4px 0 0; padding: 0; list-style: none; overflow-wrap: anywhere; }
	li { padding: 2px 0; }
	li b { color: #e2a03f; }
	pre { margin: 24px 24px 0; color: #ff8a80; white-space: pre-wrap; }
	dialog { max-width: 96vw; max-height: 96vh; padding: 0; border: 0; background: #0c0c0c; overflow: auto; }
	dialog img { max-width: none; border: 0; }
	dialog p { position: sticky; left: 0; margin: 0; padding: 8px 12px; color: #a3a3a3; }
</style>
<header>
	<h1>UI audit</h1>
	<select id="group" aria-label="Group"><option value="">Everything</option>${options(pictures.map((p) => p.group))}</select>
	<select id="theme" aria-label="Theme"><option value="">Every theme</option>${options(pictures.map((p) => p.theme))}</select>
	<select id="size" aria-label="Window size"><option value="">Every size</option>${options(pictures.map((p) => p.size))}</select>
	<input id="text" type="search" placeholder="Search names and problems" aria-label="Search">
	<label><input id="issues" type="checkbox"> Problems only</label>
	<label><input id="changed" type="checkbox"> Changed only</label>
	<output id="count"></output>
</header>
${failures.length ? `<pre>${escape(failures.join('\n'))}</pre>` : ''}
<main>${pictures.map(card).join('')}</main>
<dialog><p></p><img alt=""></dialog>
<script>
	const $ = (s) => document.querySelector(s);
	const cards = [...document.querySelectorAll('figure')];
	const apply = () => {
		let shown = 0, problems = 0;
		for (const card of cards) {
			const d = card.dataset;
			const ok = (!group.value || d.group === group.value) && (!theme.value || d.theme === theme.value) &&
				(!size.value || !d.size || d.size === size.value) && (!issues.checked || +d.issues) &&
				(!changed.checked || d.changed === 'true') && d.text.includes(text.value.toLowerCase());
			card.hidden = !ok;
			if (ok) { shown++; problems += +d.issues; }
		}
		$('main').dataset.group = group.value;
		count.value = shown + ' pictures, ' + problems + ' problems';
	};
	for (const id of ['group', 'theme', 'size', 'text', 'issues', 'changed']) $('#' + id).addEventListener('input', apply);
	const dialog = $('dialog');
	$('main').addEventListener('click', (event) => {
		const link = event.target.closest('a');
		if (!link) return;
		event.preventDefault();
		const sources = [link.getAttribute('href'), link.dataset.before].filter(Boolean);
		let at = 0;
		const show = () => {
			dialog.querySelector('img').src = sources[at];
			dialog.querySelector('p').textContent = sources.length > 1 ? (at ? 'Before' : 'After') + '. Click the picture to compare.' : '';
		};
		dialog.querySelector('img').onclick = () => { at = (at + 1) % sources.length; show(); };
		show();
		dialog.showModal();
	});
	dialog.addEventListener('click', (event) => event.target === dialog && dialog.close());
	apply();
</script>
</html>
`;
