/** Must match backend/main.lua and millennium.toml. */
export const VERSION = '0.1.1';

export const RESTART_TEXT = 'Achievement Alert needs a full restart: choose Steam > Exit, then open Steam again.';

/** True when the backend does not answer, or is a different version from this page. */
export async function needsRestart(): Promise<boolean> {
	try {
		const reply = String(await backend.get_version()).replace(/"/g, '');
		if (reply === VERSION) return false;
		console.error(`[Achievement Alert] Page is ${VERSION} but the backend is ${reply}`);
	} catch (error) {
		console.error('[Achievement Alert] Backend did not answer, or is older than this page:', String(error));
	}
	return true;
}
