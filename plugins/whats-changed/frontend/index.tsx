import { definePlugin } from 'millennium';
import { openDialog } from './dialog';
import { clearNews } from './feed';
import { clearMessage } from './message';
import { Settings } from './Settings';
import { UpdatesDialog } from './UpdatesDialog';
import { watchGames } from './watcher';

const NotesIcon = () => (
	<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
		<path fillRule="evenodd" d="M5 3h14v18H5zM8 7v2h8V7zm0 4v2h8v-2zm0 4v2h5v-2z" />
	</svg>
);

const w = window as any;

export default definePlugin(() => {
	// If Steam restarts the plugin without a page reload, clear the old item first.
	w.__whatsChangedUnmount?.();
	const stopWatching = watchGames((appId, missed, target) =>
		openDialog(<UpdatesDialog appId={appId} missed={missed} />, target, 'What changed', 720, 640),
	);
	const unmount = () => {
		stopWatching();
		clearNews();
		clearMessage();
	};
	w.__whatsChangedUnmount = unmount;

	return {
		icon: <NotesIcon />,
		content: <Settings />,
		onDismount: unmount,
	};
});
