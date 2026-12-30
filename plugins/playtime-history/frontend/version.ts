/** Must match backend/main.lua and millennium.toml. */
export const VERSION = '0.1.1';

/** True when the backend does not answer, or is a different version from this menu. */
export async function needsRestart(): Promise<boolean> {
	try {
		const reply = String(await backend.get_version()).replace(/"/g, '');
		if (reply === VERSION) return false;
		console.error(`[Playtime History] Menu is ${VERSION} but the backend is ${reply}`);
	} catch (error) {
		console.error('[Playtime History] Backend did not answer, or is older than this menu:', String(error));
	}
	return true;
}
