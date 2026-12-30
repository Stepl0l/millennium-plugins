import { useEffect, useState } from 'react';

/** Must match backend/main.lua and millennium.toml. */
export const VERSION = '0.7.0';

export const RESTART_TEXT = 'Toolkit needs a full restart: choose Steam > Exit, then open Steam again';

/** True when the backend does not answer, or is a different version from this menu. */
export async function needsRestart(): Promise<boolean> {
	try {
		const reply = String(await backend.get_version()).replace(/"/g, '');
		if (reply === VERSION) return false;
		console.error(`[Game Toolkit] Menu is ${VERSION} but the backend is ${reply}`);
	} catch (error) {
		console.error('[Game Toolkit] Backend did not answer, or is older than this menu:', String(error));
	}
	return true;
}

export function useNeedsRestart(): boolean {
	const [needed, setNeeded] = useState(false);
	useEffect(() => {
		let open = true;
		needsRestart().then((result) => open && setNeeded(result));
		return () => {
			open = false;
		};
	}, []);
	return needed;
}
