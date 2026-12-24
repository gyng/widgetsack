import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { COMMANDS } from '../bridge/contract';
import { listMicrophones } from '../stt';

export type Device = { id: string; name: string };

const audioOutputs = () => invoke<Device[]>(COMMANDS.listAudioOutputs);
/** By stable id where there is one: Windows can renumber \\.\DISPLAYn. The backend takes either. */
const displays = async (): Promise<Device[]> => {
	const list = await invoke<{ gdi: string; friendly: string; stable?: string }[]>(
		COMMANDS.listDisplayNames
	);
	return list.map((d) => ({ id: d.stable || d.gdi, name: d.friendly || d.gdi }));
};

/** One read, when Studio opens. A list that can't be read stays empty: its picker keeps the default. */
function useList(read: () => Promise<Device[]>): Device[] {
	const [list, setList] = useState<Device[]>([]);
	useEffect(() => {
		read()
			.then(setList)
			.catch(() => undefined);
	}, [read]);
	return list;
}

/** What the pickers in a widget's properties offer. */
export function useStudioDevices() {
	return {
		audioOutputs: useList(audioOutputs),
		microphones: useList(listMicrophones),
		displayNames: useList(displays)
	};
}
