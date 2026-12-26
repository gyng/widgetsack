// Opens the page of a plugin in Studio, from a widget that has nothing to show before it is set up.
// Only an overlay provides it: in Studio a click selects the widget, whose properties have the button.
import { createContext } from 'react';

export const SetupContext = createContext<((pluginId: string) => void) | null>(null);
