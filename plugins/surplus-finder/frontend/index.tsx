import { definePlugin } from 'millennium';
import { cancel, check, forInventory } from './scan';
import { Settings } from './Settings';

const CardsIcon = () => (
	<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
		<path d="M4 6h11a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zm4-4h12a1 1 0 0 1 1 1v15h-2V4H8z" />
	</svg>
);

// Called by webview/inventory.ts, which runs in Steam's inventory page.

/** @ffi */
export function get_spares(): string {
	return JSON.stringify(forInventory());
}

/** @ffi */
export function start_check(): string {
	void check();
	return 'ok';
}

/** @ffi */
export function stop_check(): string {
	cancel();
	return 'ok';
}

export default definePlugin(() => ({
	icon: <CardsIcon />,
	content: <Settings />,
	onDismount: cancel,
}));
