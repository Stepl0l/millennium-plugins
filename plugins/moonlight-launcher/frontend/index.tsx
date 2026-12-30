import { definePlugin, showContextMenu } from 'millennium';
import { MOON_PATH, mountButton } from './button';
import { clearMessage } from './message';
import { Settings } from './Settings';
import { StreamMenu } from './StreamMenu';

const MoonIcon = () => (
	<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
		<path d={MOON_PATH} />
	</svg>
);

const w = window as any;

export default definePlugin(() => {
	// If Steam restarts the plugin without a page reload, clear the old button first.
	w.__moonlightLauncherUnmount?.();
	const removeButton = mountButton((appId, target) => showContextMenu(<StreamMenu appId={appId} anchor={target} />, target, { bOverlapHorizontal: true }));
	const unmount = () => {
		removeButton();
		clearMessage();
	};
	w.__moonlightLauncherUnmount = unmount;
	return { icon: <MoonIcon />, content: <Settings />, onDismount: unmount };
});
