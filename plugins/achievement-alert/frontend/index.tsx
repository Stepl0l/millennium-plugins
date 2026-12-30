import { definePlugin, routerHook } from 'millennium';
import { start } from './checker';
import { Settings } from './Settings';
import { PAGE } from './steam';

const TrophyIcon = () => (
	<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
		<path d="M18 4V2H6v2H2v4a4 4 0 0 0 4 4h.4A6 6 0 0 0 11 15.9V19H7v3h10v-3h-4v-3.1a6 6 0 0 0 4.6-3.9h.4a4 4 0 0 0 4-4V4h-4zM4 8V6h2v4a2 2 0 0 1-2-2zm16 0a2 2 0 0 1-2 2V6h2v2z" />
	</svg>
);

const Page = () => (
	<div style={{ height: '100%', overflowY: 'auto', boxSizing: 'border-box', padding: '32px' }}>
		<div style={{ maxWidth: '760px', margin: '0 auto' }}>
			<div style={{ color: '#fff', fontSize: '22px', marginBottom: '16px' }}>Achievement Alert</div>
			<Settings />
		</div>
	</div>
);

const w = window as any;

export default definePlugin(() => {
	// If Steam restarts the plugin without a page reload, stop the old one first.
	w.__achievementAlertUnmount?.();
	routerHook.addRoute(PAGE, Page);
	const stop = start();
	const unmount = () => {
		stop();
		routerHook.removeRoute(PAGE);
		delete w.__achievementAlertUnmount;
	};
	w.__achievementAlertUnmount = unmount;

	return {
		icon: <TrophyIcon />,
		content: <Settings />,
		onDismount: unmount,
	};
});
