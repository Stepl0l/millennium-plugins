/** Must match backend/main.lua and millennium.toml. */
export const VERSION = '0.1.0';

/** True when the backend does not answer, or is a different version from this page. */
export async function needsRestart(): Promise<boolean> {
	try {
		return String(await backend.get_version()).replace(/"/g, '') !== VERSION;
	} catch (error) {
		console.error('[Delisted Shelf] Backend did not answer:', String(error));
		return true;
	}
}
