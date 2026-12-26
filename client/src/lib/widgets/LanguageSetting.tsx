// Which language the app speaks. The title bar has the same choice (studio/LanguageMenu.tsx); only here can
// it follow the system.
import { useState } from 'react';
import { isLanguage, LANGUAGES } from '../core/i18n';
import { chosenLanguage, systemLanguage } from '../i18n';
import { Field } from '../studio/kit';
import type { SwitchLanguage } from '../studio/useLanguageSwitch';
import Select from './Select';

const SYSTEM = 'system';

export default function LanguageSetting({ onChoose }: { onChoose: SwitchLanguage }) {
	const [chosen, setChosen] = useState(chosenLanguage);
	return (
		<Field
			label="Language"
			help="English is the original. The others were translated by AI, and corrections are welcome."
		>
			<Select
				value={chosen ?? SYSTEM}
				options={[
					{ value: SYSTEM, label: `Same as the system (${LANGUAGES[systemLanguage()]})` },
					...Object.entries(LANGUAGES).map(([value, label]) => ({ value, label }))
				]}
				searchable={false}
				onChange={(value) =>
					// It may be turned down, or need no new window.
					void onChoose(isLanguage(value) ? value : null).then(() => setChosen(chosenLanguage()))
				}
				aria-label="Language"
			/>
		</Field>
	);
}
