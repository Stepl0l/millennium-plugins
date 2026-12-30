// The few Steam client internals this plugin relies on, kept in one place
// because a Steam update may change them.
const w = window as any;

export function currentAppId(): number | null {
	const path: string = w.MainWindowBrowserManager?.m_lastLocation?.pathname ?? '';
	const id = Number(path.match(/\/app\/(\d+)/)?.[1] ?? 0);
	// Larger ids are non-Steam shortcuts, which only exist on this PC.
	return id > 0 && id < 2 ** 31 ? id : null;
}

export function appName(appId: number): string {
	return w.appStore?.GetAppOverviewByAppID?.(appId)?.display_name ?? '';
}

/** Asks for an .exe file. Returns undefined if cancelled. */
export async function pickProgram(title: string): Promise<string | undefined> {
	try {
		const path = await w.SteamClient.System.OpenFileDialog({
			strTitle: title,
			strInitialFile: '',
			rgFilters: [{ strFileTypeName: 'Moonlight.exe', rFilePatterns: ['*.exe'], bUseAsDefault: true }],
		});
		return typeof path === 'string' && path ? path : undefined;
	} catch (error) {
		if ((error as { result?: number })?.result === 52) return undefined; // Cancelled
		throw error;
	}
}

export function openWebsite(url: string): void {
	w.SteamClient.System.OpenInSystemBrowser(url);
}

/** Every document Steam is drawing into; the library lives in a popup window. */
export function steamDocuments(): Document[] {
	const docs = [document];
	for (const popup of w.g_PopupManager?.GetPopups?.() ?? []) {
		try {
			const doc = popup?.window?.document;
			if (doc && !docs.includes(doc)) docs.push(doc);
		} catch {
			// A window that is closing can refuse access.
		}
	}
	return docs;
}
