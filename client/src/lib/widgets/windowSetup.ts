// What a window needs registered before it renders any widget: the built-in sensors, widget types and
// plugins. Registering is idempotent, and a plugin that throws is listed as failed instead of taking the
// window down.
import '../telemetry/source';
import { registerBuiltinPlugins } from './plugins';

registerBuiltinPlugins();
