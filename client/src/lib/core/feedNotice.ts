// What a widget fed by a plugin says while it has nothing to show. No React/Tauri — unit-tested.
import { t } from './i18n';

/** `status` is the source's `<name>.status`: absent until something is set up, as nothing is fetched. */
export function feedNotice(
	status: string | null,
	{ setup, empty }: { setup: string; empty: string }
): string {
	if (status === null) return setup;
	if (status === 'connecting') return t('Loading…');
	if (status === 'error') return 'Unavailable. Check your connection.';
	return empty;
}
