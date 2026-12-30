import { definePlugin } from 'millennium';
import { History } from './History';
import { clearMessage } from './message';
import { Watcher } from './watch';

const ChartIcon = () => (
	<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
		<path d="M4 13h4v7H4zM10 4h4v16h-4zM16 9h4v11h-4z" />
	</svg>
);

const w = window as any;

export default definePlugin(() => {
	// If Steam restarts the plugin without a page reload, stop the old one so nothing is counted twice.
	w.__playtimeHistoryStop?.();
	const watcher = new Watcher();
	const stop = () => {
		watcher.stop();
		clearMessage();
	};
	w.__playtimeHistoryStop = stop;

	return {
		icon: <ChartIcon />,
		content: <History watcher={watcher} />,
		onDismount: stop,
	};
});
