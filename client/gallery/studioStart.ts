// Texts are made when a module loads, so the language comes before the app, like in src/main.tsx.
import { startLanguage } from '../src/lib/i18n';

await startLanguage();
await import('./studio');
