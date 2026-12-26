// The language, always in sight in the title bar: someone who can't read the current one finds the sign and
// their own language's name.
import { language, type Language, LANGUAGES } from '../core/i18n';
import { systemLanguage } from '../i18n';
import Icon from '../widgets/Icon';
import Select from '../widgets/Select';
import type { SwitchLanguage } from './useLanguageSwitch';

const OPTIONS = Object.entries(LANGUAGES).map(([value, label]) => ({ value, label }));

export default function LanguageMenu({ onChoose }: { onChoose: SwitchLanguage }) {
	return (
		<div className="st-language">
			<Icon name="language" size={16} />
			<Select
				value={language()}
				options={OPTIONS}
				searchable={false}
				menuMinWidth={168}
				onChange={(value) => {
					const next = value as Language;
					void onChoose(next === systemLanguage() ? null : next);
				}}
				aria-label="Language"
			/>
		</div>
	);
}
