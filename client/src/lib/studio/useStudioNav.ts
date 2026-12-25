import { useCallback, useState } from 'react';
import type { SettingsTab } from '../widgets/canvas/settingsPages';
import { SECTIONS, type SectionId } from '../widgets/canvas/studioSections';
import { useLatest } from '../widgets/canvas/useLatest';

/** Which part of Studio shows. Never in the editor state, so it is neither undone nor saved. */
export type StudioNav = ReturnType<typeof useStudioNav>;

export function useStudioNav(designing: boolean) {
	const [section, setSection] = useState<SectionId>('layouts');
	const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
	const [pluginId, setPluginId] = useState<string | null>(null);

	// By keyboard, in the order shown. Not while a custom widget is open: leaving it can need a question,
	// which a keystroke shouldn't raise.
	const now = useLatest({ section, designing });
	const gotoSection = useCallback(
		(index: number) => {
			// The last digit is the last section, as in a browser's tabs: there are more than nine.
			const to = index === 8 ? SECTIONS.at(-1) : SECTIONS[index];
			if (to && !now.current.designing) setSection(to.id);
		},
		[now]
	);
	const cycleSection = useCallback(
		(by: number) => {
			const from = SECTIONS.findIndex((s) => s.id === now.current.section);
			const to = SECTIONS[(from + by + SECTIONS.length) % SECTIONS.length];
			if (!now.current.designing) setSection(to.id);
		},
		[now]
	);

	return {
		section,
		setSection,
		settingsTab,
		setSettingsTab,
		pluginId,
		setPluginId,
		gotoSection,
		cycleSection
	};
}
