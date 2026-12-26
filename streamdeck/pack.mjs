// The Stream Deck plugin as the file its app installs: a zip of the .sdPlugin folder. The client's build
// puts it into widgetsack (client/vite.config.ts); by hand: `node streamdeck/pack.mjs [file]`.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';

const NAME = 'io.github.gyng.widgetsack.sdPlugin';
const root = fileURLToPath(new URL(`./${NAME}`, import.meta.url));

/** Every file, by its path in the zip. The plugin has the version of the app it comes with. */
export function files(version) {
	return readdirSync(root, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => {
			const file = `${entry.parentPath}/${entry.name}`.replaceAll('\\', '/');
			const name = file.slice(file.indexOf(NAME));
			let data = readFileSync(file);
			if (entry.name === 'manifest.json')
				data = Buffer.from(
					JSON.stringify({ ...JSON.parse(data.toString()), Version: `${version}.0` }, null, '\t')
				);
			return { name, data };
		})
		.sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** The same files always give the same bytes: no times are kept. */
export function zip(entries) {
	const parts = [];
	const directory = [];
	let at = 0;
	for (const { name, data } of entries) {
		const path = Buffer.from(name);
		const packed = deflateRawSync(data);
		// What the local header and the directory both say, from "version needed" on. The date is 1980-01-01.
		const facts = Buffer.alloc(26);
		facts.writeUInt16LE(20, 0);
		facts.writeUInt16LE(0x0800, 2);
		facts.writeUInt16LE(8, 4);
		facts.writeUInt16LE(0x21, 8);
		facts.writeUInt32LE(crc32(data), 10);
		facts.writeUInt32LE(packed.length, 14);
		facts.writeUInt32LE(data.length, 18);
		facts.writeUInt16LE(path.length, 22);
		const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), facts, path, packed]);
		const rest = Buffer.alloc(14);
		rest.writeUInt32LE(at, 10);
		directory.push(
			Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), facts, rest, path])
		);
		parts.push(local);
		at += local.length;
	}
	const list = Buffer.concat(directory);
	const end = Buffer.alloc(22);
	end.write('PK\x05\x06', 'latin1');
	end.writeUInt16LE(entries.length, 8);
	end.writeUInt16LE(entries.length, 10);
	end.writeUInt32LE(list.length, 12);
	end.writeUInt32LE(at, 16);
	return Buffer.concat([...parts, list, end]);
}

export const pack = (version) => zip(files(version));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const { version } = JSON.parse(
		readFileSync(new URL('../client/package.json', import.meta.url), 'utf8')
	);
	writeFileSync(process.argv[2] ?? 'widgetsack.streamDeckPlugin', pack(version));
}
