// Films Studio being used: a pointer that glides, presses and drags, one frame at a time on a stopped
// clock, so a busy computer cannot make it stutter. For readme-shots.mjs and readme-films.mjs.

/** `page` needs its clock paused. `keep` is called for every frame to photograph it. */
export async function hand(page, { fps, keep, at = { x: 600, y: 700 } }) {
	const FRAME = 1000 / fps;
	const frames = (seconds) => Math.max(1, Math.round(seconds * fps));
	await page.evaluate(() => {
		const pointer = document.createElement('div');
		pointer.innerHTML =
			'<svg width="20" height="26" viewBox="0 0 20 26"><path d="M2 2v19l5-4.6 3.4 7.6 3.4-1.5-3.4-7.5h7z" fill="#111" stroke="#fff" stroke-width="1.6"/></svg>';
		pointer.style.cssText = 'position:fixed;left:-2px;top:-2px;z-index:99999;pointer-events:none';
		document.body.append(pointer);
		const follow = (e) => {
			pointer.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
		};
		addEventListener('pointermove', follow, true);
		addEventListener('dragover', follow, true); // what a drag out of the list sends instead
	});
	const film = async (seconds = 0) => {
		for (let i = 0; i < frames(seconds); i++) {
			await page.clock.runFor(Math.round(FRAME));
			await page.evaluate((ms) => {
				for (const motion of document.getAnimations()) {
					motion.pause();
					const end = motion.effect.getComputedTiming().endTime;
					if (Number(motion.currentTime) + ms >= end) motion.finish();
					else motion.currentTime = Number(motion.currentTime) + ms;
				}
			}, FRAME);
			await keep();
		}
	};
	const glide = async (to, seconds) => {
		const from = at;
		const count = frames(seconds);
		for (let i = 1; i <= count; i++) {
			const t = i / count;
			const eased = t * t * (3 - 2 * t);
			at = { x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased };
			await page.mouse.move(at.x, at.y);
			await film();
		}
	};
	const middle = async (locator) => {
		const box = await locator.boundingBox();
		return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	};
	/** Where to hold `size` so that it lands `x` right of or `y` under `box`, a little off. */
	const near = (box, size, { x, y }) => ({
		x: box.x + (x ? box.width + x : 0) + size.width / 2 + 5,
		y: box.y + (y ? box.height + y : 0) + size.height / 2 + 4
	});
	const press = async (locator) => {
		await glide(await middle(locator), 0.6);
		await page.mouse.down();
		await page.mouse.up();
		await film(0.27);
	};
	/** Drags to a place. Studio has to say `words` there, or the film would show something else. */
	const drag = async (locator, to, words) => {
		await glide(await middle(locator), 0.67);
		await page.mouse.down();
		await film(0.13);
		await glide(to, 1.07);
		await film(0.53);
		const text = words && (await page.locator('.drag-hint').textContent());
		if (words && !text.includes(words)) throw new Error(`the clip shows "${text}", not "${words}"`);
		await page.mouse.up();
		await film(0.67);
	};
	await page.mouse.move(at.x, at.y);
	return { film, glide, middle, near, press, drag };
}
