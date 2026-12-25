// Draws the Mac app icon from branding/mac/icon.html. Needs a Mac:
//   npm run gen:mac-art
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { draw, root } from './mac-draw.mjs';

const out = mkdtempSync(join(tmpdir(), 'mac-art-'));
try {
	const full = join(out, 'icon.png');
	await draw('icon.html', 1024, 1024, [1], () => full);
	const set = join(out, 'icon.iconset');
	mkdirSync(set);
	for (const size of [16, 32, 128, 256, 512])
		for (const scale of [1, 2]) {
			const px = String(size * scale);
			const file = join(set, `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`);
			execFileSync('sips', ['-z', px, px, full, '--out', file]);
		}
	const icon = join(root, 'widgetsack/icons/icon.icns');
	execFileSync('iconutil', ['-c', 'icns', set, '-o', icon]);
	console.log(icon);
} finally {
	rmSync(out, { recursive: true });
}
