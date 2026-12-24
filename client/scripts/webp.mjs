// Joins screenshots into an animated WebP, which GitHub plays inline. The browser that took them encodes
// each still; this only writes the container, so it needs no encoder installed.
// Format: https://developers.google.com/speed/webp/docs/riff_container

const u24 = (value) => Buffer.from([value & 255, (value >> 8) & 255, (value >> 16) & 255]);

function chunk(name, data) {
	const head = Buffer.alloc(8);
	head.write(name, 0, 'latin1');
	head.writeUInt32LE(data.length, 4);
	return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
}

/** The picture itself, without the color profile and metadata around it. */
function pictureOf(webp) {
	const parts = [];
	for (let at = 12; at + 8 <= webp.length;) {
		const size = webp.readUInt32LE(at + 4);
		if (['VP8 ', 'VP8L', 'ALPH'].includes(webp.toString('latin1', at, at + 4)))
			parts.push(chunk(webp.toString('latin1', at, at + 4), webp.subarray(at + 8, at + 8 + size)));
		at += 8 + size + (size % 2);
	}
	return Buffer.concat(parts);
}

/** Encode only what changed since the previous frame. Runs in the page. */
async function encode({ png, quality }) {
	const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
	const { width, height } = image;
	const canvas = new OffscreenCanvas(width, height);
	const context = canvas.getContext('2d', { willReadFrequently: true });
	context.drawImage(image, 0, 0);
	const now = new Uint32Array(context.getImageData(0, 0, width, height).data.buffer);
	const before = window.previousFrame;
	window.previousFrame = now;
	let [left, top, right, bottom] = before ? [width, height, -1, -1] : [0, 0, width - 1, height - 1];
	if (before)
		for (let i = 0; i < now.length; i++) {
			if (now[i] === before[i]) continue;
			const x = i % width;
			const y = (i - x) / width;
			left = Math.min(left, x);
			right = Math.max(right, x);
			top = Math.min(top, y);
			bottom = Math.max(bottom, y);
		}
	if (right < 0) return null;
	// The container places frames on even pixels.
	left -= left % 2;
	top -= top % 2;
	const box = { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
	const cut = new OffscreenCanvas(box.w, box.h);
	cut.getContext('2d', { alpha: false }).drawImage(canvas, -left, -top);
	const bytes = new Uint8Array(
		await (await cut.convertToBlob({ type: 'image/webp', quality })).arrayBuffer()
	);
	let text = '';
	for (let i = 0; i < bytes.length; i += 32768)
		text += String.fromCharCode(...bytes.subarray(i, i + 32768));
	return { ...box, webp: btoa(text) };
}

/** `frames`: `{ png: Buffer, ms }`, all of one size. Returns the bytes of a clip that loops. */
export async function animate(browser, frames, { width, height, quality = 0.85 }) {
	const page = await browser.newPage();
	const shown = [];
	for (const { png, ms } of frames) {
		const part = await page.evaluate(encode, { png: png.toString('base64'), quality });
		if (part) shown.push({ ...part, ms });
		else shown.at(-1).ms += ms;
	}
	await page.close();
	const size = [u24(width - 1), u24(height - 1)];
	const body = Buffer.concat([
		Buffer.from('WEBP', 'latin1'),
		chunk('VP8X', Buffer.concat([Buffer.from([2, 0, 0, 0]), ...size])), // 2: animated
		chunk('ANIM', Buffer.alloc(6)), // loops for ever
		...shown.map(({ x, y, w, h, ms, webp }) =>
			chunk(
				'ANMF',
				Buffer.concat([
					...[x / 2, y / 2, w - 1, h - 1, ms].map(u24),
					Buffer.from([2]), // drawn over what is there, without blending
					pictureOf(Buffer.from(webp, 'base64'))
				])
			)
		)
	]);
	const head = Buffer.alloc(8);
	head.write('RIFF', 0, 'latin1');
	head.writeUInt32LE(body.length, 4);
	return Buffer.concat([head, body]);
}
