// Leads from a widget that has nothing to show yet to where it is set up in Studio.
import { createContext } from 'react';

/** Opens the page of a plugin, or the properties of a widget. Only an overlay provides it: in Studio a
 * click selects the widget, which shows the same. */
export type OpenSetup = (target: { plugin: string } | { widget: string }) => void;
export const SetupContext = createContext<OpenSetup | null>(null);

/** What a click selects in Studio: the widget around, or the group it is in. */
export const WidgetIdContext = createContext<string | null>(null);
