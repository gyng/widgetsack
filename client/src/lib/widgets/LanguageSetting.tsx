// Which language the app speaks. Texts are made when a window loads, so the windows load again: the widgets
// by themselves (lib/i18n.tsx), and Studio when you say so, because it may hold unsaved work.
import { useState } from 'react';
import { isLanguage, language, type Language, LANGUAGES } from '../core/i18n';
import { chooseLanguage, chosenLanguage, reloadWindow, systemLanguage } from '../i18n';
import { Action, Actions, Field, Note } from '../studio/kit';
import Select from './Select';

const SYSTEM = 'system';

export default function LanguageSetting() {
	const [chosen, setChosen] = useState<Language | null>(chosenLanguage);
	const system = systemLanguage();
	const waiting = (chosen ?? system) !== language();
	return (
		<>
			<Field
				label="Language"
				help="English is the original. The others were translated by AI, and corrections are welcome."
			>
				<Select
					value={chosen ?? SYSTEM}
					options={[
						{ value: SYSTEM, label: `Same as the system (${LANGUAGES[system]})` },
						...Object.entries(LANGUAGES).map(([value, label]) => ({ value, label }))
					]}
					onChange={(value) => {
						const next = isLanguage(value) ? value : null;
						setChosen(next);
						chooseLanguage(next);
					}}
					aria-label="Language"
				/>
			</Field>
			{waiting && (
				<>
					<Note>Studio changes when it loads again. Save your work first.</Note>
					<Actions>
						<Action onClick={reloadWindow}>Load Studio again</Action>
					</Actions>
				</>
			)}
		</>
	);
}
