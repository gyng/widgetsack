import { invoke } from '@tauri-apps/api/core';
import type { SharedValues } from '../core/sharedSensors';
import { COMMANDS } from './contract';
import { currentWindowLabel } from './studioWindow';

/** Only overlays share: Studio shows a copy of the same widget, whose values would fight with theirs. */
export const sharesSensors = (): boolean => /^(main|overlay)/.test(currentWindowLabel());

/** All that the widget `owner` shares now; nothing when it is gone. */
export const shareWidgetSensors = (owner: string, values: SharedValues): Promise<void> =>
	invoke(COMMANDS.shareWidgetSensors, { owner, values });
