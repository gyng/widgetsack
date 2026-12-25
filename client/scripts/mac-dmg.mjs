// Packs a built widgetsack.app into the Mac download:
//   npm run mac:dmg -- <path to widgetsack.app> [output folder]
// The app is signed for this machine only ("ad hoc"), not by Apple: macOS asks before opening a downloaded copy.
// Needs a Mac and uv (https://docs.astral.sh/uv), which runs dmgbuild.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [source, folder = 'target/dmg'] = process.argv.slice(2);
if (!source) throw new Error('usage: npm run mac:dmg -- <widgetsack.app> [output folder]');
const root = resolve(import.meta.dirname, '../..');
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
	const here = join(root, 'branding/mac');
	run(
		'uvx',
		'dmgbuild@1.6.5',
		'-s',
		join(here, 'dmg.py'),
		'-D',
		`app=${app}`,
		'-D',
		`here=${here}`,
		'widgetsack',
		dmg
	);
	run('hdiutil', 'verify', '-quiet', dmg);
	console.log(dmg);
} finally {
	rmSync(stage, { recursive: true });
}
