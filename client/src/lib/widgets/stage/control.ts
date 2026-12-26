// A widget asked to do something (HA light toggle, now-playing transport, or a button's macro). The
// Tauri calls live in the plugins' command adapters, not in the prop-only meters (AGENTS.md §6): this
// only finds the handler. Now Playing claims `media`; Home Assistant claims the `*` catch-all (any other
// {domain, service} is an HA service call, with the `ha.<entity>` sensor fallback).
import { normalizeMacro, OPEN, openedBy, runMacro, type MacroAction } from '../../core/macro';
import { openTarget } from '../../bridge/open';
import { actionHandlerFor } from '../plugin';

export type WidgetControl = MacroAction & { id: string; sensor?: string };

/** Rejects when the handler does, so a macro run can record the failed step. */
async function dispatch(sensor: string | undefined, action: MacroAction): Promise<void> {
	if (action.domain === OPEN) return openTarget(openedBy(action), action.service === 'link');
	const handler = actionHandlerFor(action.domain);
	if (handler) await handler(action, { sensor });
	else console.warn(`no action handler registered for control domain "${action.domain}"`, action);
}

export async function controlWidget({
	sensor,
	domain,
	service,
	data
}: WidgetControl): Promise<void> {
	// A macro is an ordered action list. Continue on error, so one offline call doesn't abort the rest.
	if (domain === 'macro') {
		const results = await runMacro(normalizeMacro(data?.actions), (a) => dispatch(sensor, a));
		const failed = results.filter((r) => !r.ok).length;
		if (failed) console.warn(`macro: ${failed}/${results.length} action(s) failed`);
		return;
	}
	try {
		await dispatch(sensor, { domain, service, data });
	} catch (err) {
		// Non-fatal: the next state_changed / media telemetry tick reconciles the widget anyway.
		console.warn('control failed', err);
	}
}
