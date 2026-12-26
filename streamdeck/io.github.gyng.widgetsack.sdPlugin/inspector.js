// The settings of one key or dial, in the Stream Deck app.
// eslint-disable-next-line no-unused-vars -- the Stream Deck app calls it
window.connectElgatoStreamDeckSocket = (port, uuid, event, _info, actionInfo) => {
	const { action, payload } = JSON.parse(actionInfo);
	const settings = { ...payload.settings };
	const kind = action.split('.').at(-1);
	const socket = new WebSocket(`ws://127.0.0.1:${port}`);
	const send = (message) => socket.send(JSON.stringify({ action, context: uuid, ...message }));

	const mine = [...document.querySelectorAll('[data-for]')].filter(
		(row) => row.dataset.for === kind && [undefined, payload.controller].includes(row.dataset.on)
	);
	const fields = mine.map((row) => row.querySelector('[name]')).filter(Boolean);
	for (const row of mine) row.hidden = false;
	for (const field of fields) {
		if (settings[field.name] !== undefined) field.value = settings[field.name];
		field.addEventListener('change', () => {
			if (field.value === '') delete settings[field.name];
			else settings[field.name] = field.value;
			send({ event: 'setSettings', payload: settings });
		});
	}

	const offer = (name, choices) => {
		const field = fields.find((f) => f.name === name);
		if (!field) return;
		field.replaceChildren(field.options[0]);
		for (const { id, name: text } of choices) field.add(new Option(text, id));
		const chosen = settings[name] ?? '';
		// What was chosen stays, also while its monitor or layout is gone.
		if (chosen && !choices.some(({ id }) => id === chosen))
			field.add(new Option('Not found', chosen));
		field.value = chosen;
	};
	socket.onopen = () => {
		socket.send(JSON.stringify({ event, uuid }));
		send({ event: 'sendToPlugin', payload: {} });
	};
	socket.onmessage = ({ data }) => {
		const message = JSON.parse(data);
		if (message.event !== 'sendToPropertyInspector') return;
		const { connected, layouts, monitors } = message.payload;
		document.getElementById('off').hidden = connected;
		offer('monitor', monitors);
		offer('layout', layouts);
	};
};
