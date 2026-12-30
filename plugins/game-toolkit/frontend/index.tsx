import { definePlugin, showContextMenu } from 'millennium';
import { FolderMenu } from './FolderMenu';
import { clearMessage } from './message';
import { mountButton } from './playBar';
import { watchGames } from './saves';
import { watchVolume } from './volume';
import { watchScreenshots } from './screenshots';
import { Settings } from './Settings';

const FolderIcon = () => (
	<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
		<path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z" />
	</svg>
);

const w = window as any;

export default definePlugin(() => {
	// If Steam restarts the plugin without a page reload, clear the old button first.
	w.__gameToolkitUnmount?.();
	const removeButton = mountButton((appId, target) => {
		// Line the menu up with the left edge of the text, just below it.
		showContextMenu(<FolderMenu appId={appId} anchor={target} />, target, { bOverlapHorizontal: true });
	});
	const stopWatching = watchGames();
	const stopVolume = watchVolume();
	const stopScreenshots = watchScreenshots();
	const unmount = () => {
		removeButton();
		stopWatching();
		stopVolume();
		stopScreenshots();
		clearMessage();
	};
	w.__gameToolkitUnmount = unmount;

	return {
		icon: <FolderIcon />,
		content: <Settings />,
		onDismount: unmount,
	};
});
