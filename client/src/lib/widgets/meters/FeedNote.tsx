import { feedNotice } from '../../core/feedNotice';
import SetupLink from './SetupLink';

type Props = {
	/** The source's status, null until something is set up. */
	status: string | null;
	/** Where to set it up, unless that is in the widget's own settings. */
	plugin?: string;
	setup: string;
	empty: string;
};

/** Why a widget fed by a plugin is empty, with the way to set it up. */
export default function FeedNote({ status, plugin, setup, empty }: Props) {
	const said = feedNotice(status, { setup, empty });
	return status === null ? <SetupLink plugin={plugin}>{said}</SetupLink> : <>{said}</>;
}
