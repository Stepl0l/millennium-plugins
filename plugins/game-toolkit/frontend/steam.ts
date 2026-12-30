// The few Steam client internals this plugin relies on, kept in one place
// because a Steam update may change them.
const w = window as any;

export function currentAppId(): number | null {
	const path: string = w.MainWindowBrowserManager?.m_lastLocation?.pathname ?? '';
	const match = path.match(/\/app\/(\d+)/);
	const id = match ? Number(match[1]) : 0;
	// Larger ids are non-Steam shortcuts.
	return id > 0 && id < 2 ** 31 ? id : null;
}

export function appName(appId: number): string {
	return w.appStore?.GetAppOverviewByAppID?.(appId)?.display_name ?? '';
}

/** The space an installed game takes, such as "45 GB". Empty if it isn't installed or Steam doesn't say. */
export function diskSpace(appId: number): string {
	const app = w.appStore?.GetAppOverviewByAppID?.(appId);
	const bytes = app?.local_per_client_data?.installed ? Number(app.size_on_disk) || 0 : 0;
	if (bytes <= 0) return '';
	const gb = bytes / 1024 ** 3;
	return gb >= 1 ? `${gb.toFixed(gb < 10 ? 1 : 0)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

/** The signed-in account's userdata folder name, or '' if unknown. */
export function accountId(): string {
	const steamId = w.App?.m_CurrentUser?.strSteamID;
	if (!/^\d{17}$/.test(steamId ?? '')) return '';
	return (BigInt(steamId) - BigInt('76561197960265728')).toString();
}

export function openFolder(path: string): void {
	w.SteamClient.System.OpenLocalDirectoryInSystemExplorer(path);
}

/** Asks for a folder. Returns undefined if cancelled. */
export async function pickFolder(title: string): Promise<string | undefined> {
	try {
		const path = await w.SteamClient.System.OpenFileDialog({ strTitle: title, strInitialFile: '', bChooseDirectory: true });
		return typeof path === 'string' && path ? path : undefined;
	} catch (error) {
		if ((error as { result?: number })?.result === 52) return undefined; // Cancelled
		throw error;
	}
}

export function onGameRunning(callback: (appId: number, instance: number, running: boolean) => void): () => void {
	const registration = w.SteamClient.GameSessions.RegisterForAppLifetimeNotifications((event: any) =>
		callback(event.unAppID, event.nInstanceID, event.bRunning),
	);
	return () => registration.unregister();
}

/** Waits until Steam reports launch options that `accept` allows. Undefined if it never does. */
function watchLaunchOptions(appId: number, accept: (options: string) => boolean, timeout = 4000): Promise<string | undefined> {
	return new Promise((resolve) => {
		let registration: { unregister(): void } | undefined;
		let finished = false;
		const finish = (options?: string) => {
			if (finished) return;
			finished = true;
			clearTimeout(timer);
			registration?.unregister();
			resolve(options);
		};
		const timer = setTimeout(finish, timeout);
		registration = w.SteamClient.Apps.RegisterForAppDetails(appId, (details: any) => {
			const options = details?.strLaunchOptions;
			if (typeof options === 'string' && accept(options)) finish(options);
		});
		// Steam may answer before registering returns.
		if (finished) registration?.unregister();
	});
}

export function readLaunchOptions(appId: number): Promise<string | undefined> {
	return watchLaunchOptions(appId, () => true);
}

/** Sets launch options and waits for Steam to confirm them. */
export async function writeLaunchOptions(appId: number, options: string): Promise<boolean> {
	w.SteamClient.Apps.SetAppLaunchOptions(appId, options);
	return (await watchLaunchOptions(appId, (now) => now.trim() === options.trim())) !== undefined;
}

/** Runs when a screenshot has been saved. The id is text: non-Steam games have very large ones. */
export function onScreenshot(callback: (gameId: string, handle?: number) => void): () => void {
	const registration = w.SteamClient.GameSessions.RegisterForScreenshotNotification((event: any) => {
		if (event.strOperation === 'written') callback(String(event.details?.strGameID || event.unAppID), event.details?.hHandle);
	});
	return () => registration.unregister();
}

/** A game's name from its id, including non-Steam games, whose app id is the top half of a 64-bit id. */
export function nameOfGameId(gameId: string): string {
	const id = BigInt(gameId);
	return appName(Number(id >> 32n || id)) || `Game ${gameId}`;
}

/** Where Steam keeps one of its screenshots. */
export async function screenshotPath(gameId: string, handle: number): Promise<string> {
	return String((await w.SteamClient.Screenshots.GetLocalScreenshotPath(gameId, handle)) ?? '');
}

/** Deletes one screenshot from Steam, the same way as Steam's own Delete button. */
export async function deleteScreenshot(gameId: string, handle: number): Promise<boolean> {
	const reply = await w.SteamClient.Screenshots.DeleteLocalScreenshots([{ gameID: gameId, rgHandles: [handle] }]);
	return !!reply?.bSuccess;
}

export function openScreenshots(appId: number): void {
	w.SteamClient.Screenshots.ShowScreenshotsOnDisk(String(appId));
}

export function openWiki(appId: number): void {
	w.SteamClient.System.OpenInSystemBrowser(`https://www.pcgamingwiki.com/api/appid.php?appid=${appId}`);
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
