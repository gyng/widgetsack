// The sound a timer makes when it is done: three short notes, made here so that no file is needed.
export function chime(Context: typeof AudioContext | undefined = globalThis.AudioContext): void {
	if (!Context) return;
	const audio = new Context();
	const at = audio.currentTime;
	[880, 1108.7, 1318.5].forEach((pitch, i) => {
		const note = audio.createOscillator();
		const volume = audio.createGain();
		const start = at + i * 0.18;
		note.frequency.value = pitch;
		volume.gain.setValueAtTime(0.0001, start);
		volume.gain.exponentialRampToValueAtTime(0.2, start + 0.02);
		volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.5);
		note.connect(volume).connect(audio.destination);
		note.start(start);
		note.stop(start + 0.5);
		if (i === 2) note.onended = () => void audio.close();
	});
}
