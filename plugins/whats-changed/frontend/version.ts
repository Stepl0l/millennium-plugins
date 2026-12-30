/** Must match backend/main.lua and millennium.toml. */
export const VERSION = '0.1.0';

/** True when the backend does not answer, or is a different version from this page. */
export async function needsRestart(): Promise<boolean> {
	try {
		const reply = String(await backend.get_version()).replace(/"/g, '');
		if (reply === VERSION) return false;
		console.error(`[What Changed] Page is ${VERSION} but the backend is ${reply}`);
	} catch (error) {
		console.error('[What Changed] Backend did not answer, or is older than this page:', String(error));
	}
	return true;
}
