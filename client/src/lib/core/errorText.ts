// What went wrong, in the user's language. The backend says it in English; the texts below are the ones people
// can run into, exactly as in the Rust source (errorText.test.ts checks that), with `{0}` where it puts
// a value in. Any other error stays English. Pure.
import { t } from './i18n';

/** The more particular one first, as `{0}` takes anything. */
export const ERRORS = [
	'the model declined to answer this',
	'no API key configured — set one in the AI Provider settings',
	'no API key configured',
	'LLM request failed: HTTP {0}',
	'the model returned no text',
	'invalid base URL: {0}',
	'base URL must be https:// (plain http:// is only allowed for this PC or the local network)',
	'base URL must be https:// (got {0}://)',
	'enter the API key again to save a different base URL or an insecure connection',
	'enter the API key explicitly to test a different base URL or an insecure connection',
	'AI provider not configured',
	'could not list models: HTTP {0}',
	"the '{0}' provider has no speech-to-text endpoint — use an OpenAI-compatible provider",
	"the '{0}' provider has no text-to-speech endpoint — use an OpenAI-compatible provider",
	'no audio captured',
	'transcription failed: HTTP {0}',
	'no transcription text in response',
	'speech synthesis failed: HTTP {0}',
	'speech synthesis returned no audio',
	'HA rejected the access token — update it in the Home Assistant settings',
	'enter the access token again to use a different server or an insecure connection',
	'no access token — enter one to test',
	'could not connect: {0}',
	'timed out waiting for the authentication result',
	'HA not configured',
	'enter the password again to use a different broker or a less secure connection',
	'Enter a valid HTTP, HTTPS, or webcal calendar address',
	'At most {0} calendars',
	'saved credentials were protected on another system; enter them again',
	'Audio session has ended',
	'Audio mixer requires Windows',
	'Microphone control requires Windows',
	'The monitor gave no brightness',
	'Monitor brightness works on Windows only',
	'Codex CLI could not start. Install it and sign in.',
	'Codex returned no usable usage response',
	'Codex usage unavailable. Check CLI sign-in.',
	'Provider usage request failed',
	'Provider returned invalid usage JSON',
	'Usage command failed or exceeded the output limit. Test it in Studio.',
	'Usage command must print a version 1 JSON object',
	'Set an environment variable name for the OpenRouter key',
	'OpenRouter key environment variable is not set',
	'OMP usage command failed',
	'Claude Code is refreshing this login; retrying later',
	'Claude subscription login not found. Sign in to Claude Code.',
	'Claude token refresh request failed',
	'Claude token refresh returned HTTP {0}',
	'GitHub rate limit hit, try again later',
	'update check failed: HTTP {0}',
	'update check failed: {0}',
	'package download failed: HTTP {0}',
	'package download failed: {0}',
	'unrecognized source — use owner/repo, a github.com repo URL, or an https URL ending in /plugin.json',
	'downloaded plugin.json is not valid JSON',
	'Nothing to open',
	'Not a web page',
	'There is no app, file or folder called {0}',
	'No app on this computer opens {0}',
	'Windows could not open {0} (error {1})',
	'Not a path or an address',
	'Could not open {0}',
	'Set a command first',
	'Command exceeds 8192 bytes',
	'Could not start the shell: {0}',
	'Command timed out after {0} seconds',
	'Could not read command output: {0}',
	'invalid sack name',
	'invalid theme name',
	'invalid layout name',
	'no physical monitor for this display (DDC/CI unavailable)',
	'the monitor did not answer (is DDC/CI on in its menu?)',
	'the monitor refused (DDC/CI off in its menu, or an unsupported value)',
	'unrecognised shortcut "{0}": {1}',
	'"{0}" needs Ctrl, Alt or Win so it doesn\'t block normal typing',
	'"{0}" is reserved for the rescue shortcut',
	'at most {0} switches',
	'there is no audio output',
	'that audio output is not connected',
	'this output has no volume control',
	'this output has no mute control',
	'Enter a valid HTTP or HTTPS URL',
	'Use HTTP or HTTPS without embedded credentials',
	'Service check timed out after 10 seconds',
	'at most 8 readings',
	'at most 12 widgets',
	'at most {0} in the tray',
	'the icon is too large',
	'the icons are too large',
	'This build comes without the plugin',
	'not supported on this system'
];

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const patterns = ERRORS.map((text) => ({
	text,
	pattern: new RegExp(
		`^${text
			.split(/\{\d\}/)
			.map(literal)
			.join('(.*)')}$`,
		's'
	)
}));

/** An error in the user's language, for people to read. For a log, use `String(err)`. */
export function errorText(err: unknown): string {
	const said = err instanceof Error ? err.message : String(err);
	for (const { text, pattern } of patterns) {
		const values = pattern.exec(said);
		if (values) return t(text, ...values.slice(1));
	}
	return said;
}
