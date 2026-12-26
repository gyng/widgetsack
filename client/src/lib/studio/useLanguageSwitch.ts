// Another language opens the windows again, because texts are made when a window loads. Studio may hold a
// layout that is not saved: say so, and save it first.
import { useCallback } from 'react';
import { language, type Language } from '../core/i18n';
import { chooseLanguage, reloadWindow, systemLanguage } from '../i18n';
import type { useLayoutSession } from '../widgets/canvas/useLayoutSession';

/** `null` follows the system. */
export type SwitchLanguage = (next: Language | null) => Promise<void>;

export function useLanguageSwitch({
	dirty,
	prepareClose
}: Pick<ReturnType<typeof useLayoutSession>, 'dirty' | 'prepareClose'>): SwitchLanguage {
	return useCallback(
		async (next) => {
			if ((next ?? systemLanguage()) === language()) return chooseLanguage(next);
			if (dirty && !window.confirm('Save the layout and change the language?')) return;
			if (!(await prepareClose())) return;
			chooseLanguage(next);
			reloadWindow();
		},
		[dirty, prepareClose]
	);
}
