// The few Steam client internals this plugin relies on, kept in one place
// because a Steam update may change them.
const w = window as any;

const YEAR_SECONDS = 31536000;

export const nowSeconds = () => Math.floor(Date.now() / 1000);

/** The game whose library page is open, or null. */
export function currentAppId(): number | null {
	const path: string = w.MainWindowBrowserManager?.m_lastLocation?.pathname ?? '';
	const match = path.match(/\/app\/(\d+)/);
	const id = match ? Number(match[1]) : 0;
	// Larger ids are non-Steam shortcuts.
	return id > 0 && id < 2 ** 31 ? id : null;
}

export function appName(appId: number): string {
	return w.appStore?.GetAppOverviewByAppID?.(appId)?.display_name || 'This game';
}

// Steam treats times in its first year as "never", so do the same.
const cleanTime = (time: unknown) => (typeof time === 'number' && time >= YEAR_SECONDS ? time : 0);

/** When the game was last played, in seconds, or 0 if never or unknown. */
export function lastPlayed(appId: number): number {
	return cleanTime(w.appStore?.GetAppOverviewByAppID?.(appId)?.rt_last_time_played);
}

export function allLastPlayed(): [appId: number, time: number][] {
	return Array.from(w.appStore?.allApps ?? [], (app: any) => [app.appid, cleanTime(app.rt_last_time_played)]);
}

/** Keeps two people who share this computer apart. Only used in names of locally stored values. */
export function accountId(): string {
	const steamId = w.App?.m_CurrentUser?.strSteamID;
	return /^\d{17}$/.test(steamId ?? '') ? (BigInt(steamId) - BigInt('76561197960265728')).toString() : 'unknown';
}

export function onGameStarted(callback: (appId: number) => void): () => void {
	const registration = w.SteamClient.GameSessions.RegisterForAppLifetimeNotifications((event: any) => {
		if (event.bRunning) callback(event.unAppID);
	});
	return () => registration.unregister();
}

const STEAM_HOSTS = ['store.steampowered.com', 'steamcommunity.com'];

export function isSteamLink(link: string): boolean {
	try {
		const url = new URL(link);
		return url.protocol === 'https:' && STEAM_HOSTS.includes(url.hostname) && !url.port && !url.username && !url.password;
	} catch {
		return false;
	}
}

/** Opens a Steam page in the user's web browser, so the list stays open. Refuses anything else. */
export function openSteamLink(link: string): boolean {
	if (!isSteamLink(link)) return false;
	w.SteamClient.System.OpenInSystemBrowser(link);
	return true;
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
