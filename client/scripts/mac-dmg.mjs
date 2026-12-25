// Packs a built widgetsack.app into the Mac download:
//   npm run mac:dmg -- <path to widgetsack.app> [output folder]
// The app is signed for this machine only ("ad hoc"), not by Apple: macOS asks before opening a downloaded copy.
// Needs a Mac, Playwright's Chromium and uv (https://docs.astral.sh/uv), which runs dmgbuild.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { draw, root } from './mac-draw.mjs';

const [source, folder = 'target/dmg'] = process.argv.slice(2);
if (!source) throw new Error('usage: npm run mac:dmg -- <widgetsack.app> [output folder]');
const cwd = process.env.INIT_CWD ?? process.cwd();
const out = process.argv[3] ? resolve(cwd, folder) : join(root, folder);
const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();

const stage = mkdtempSync(join(tmpdir(), 'mac-dmg-'));
try {
	const app = join(stage, 'widgetsack.app');
	run('ditto', resolve(cwd, source), app);
	copyFileSync(join(root, 'widgetsack/icons/icon.icns'), join(app, 'Contents/Resources/icon.icns'));
	run('xattr', '-cr', app);
	run('codesign', '--force', '--deep', '--sign', '-', app);
	run('codesign', '--verify', '--deep', '--strict', app);
	const plist = join(app, 'Contents/Info.plist');
	const version = run('plutil', '-extract', 'CFBundleShortVersionString', 'raw', plist);
	const arch = run('lipo', '-archs', join(app, 'Contents/MacOS/widgetsack'));
	const name = { arm64: 'aarch64', x86_64: 'x64' }[arch] ?? 'universal';
	mkdirSync(out, { recursive: true });
	const dmg = join(out, `widgetsack_${version}_${name}.dmg`);
	rmSync(dmg, { force: true });
	// The window's background, with this app's version on it.
	const png = (scale) => join(stage, `dmg${scale}.png`);
	await draw(`dmg.html#${version}`, 660, 420, [1, 2], png);
	run('sips', '-s', 'dpiWidth', '144', '-s', 'dpiHeight', '144', png(2));
	const background = join(stage, 'background.tiff');
	run('tiffutil', '-cathidpicheck', png(1), png(2), '-out', background);
	run(
		'uvx',
		'dmgbuild@1.6.5',
		'-s',
		join(root, 'branding/mac/dmg.py'),
		'-D',
		`app=${app}`,
		'-D',
		`background=${background}`,
		'widgetsack',
		dmg
	);
	run('hdiutil', 'verify', '-quiet', dmg);
	console.log(dmg);
} finally {
	rmSync(stage, { recursive: true });
}
