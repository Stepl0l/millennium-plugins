// The few Steam client internals this plugin relies on, kept in one place
// because a Steam update may change them.
import { FIRST_SHORTCUT, SteamTotal, UNKNOWN_GAME } from './recorder';

const w = window as any;

/** The signed-in account's userdata folder name, or '' if unknown. */
export function accountId(): string {
	const steamId = w.App?.m_CurrentUser?.strSteamID;
	if (!/^\d{17}$/.test(steamId ?? '')) return '';
	return (BigInt(steamId) - BigInt('76561197960265728')).toString();
}

export function appName(app: number): string {
	return w.appStore?.GetAppOverviewByAppID?.(app)?.display_name || (app ? `Game ${app}` : UNKNOWN_GAME);
}

export function openFolder(path: string): void {
	w.SteamClient.System.OpenLocalDirectoryInSystemExplorer(path);
}

/** For non-Steam games Steam may give 0 as the app. */
export function onGameRunning(callback: (app: number, instance: number, running: boolean) => void): () => void {
	const registration = w.SteamClient.GameSessions.RegisterForAppLifetimeNotifications((event: any) =>
		callback(Number(event.unAppID) || 0, Number(event.nInstanceID) || 0, !!event.bRunning),
	);
	return () => registration.unregister();
}

/** App ids Steam itself shows as running, non-Steam games included. */
export function runningApps(): number[] {
	return [...(w.SteamUIStore?.RunningApps ?? [])].map((app: any) => app?.appid).filter((app) => app > 0);
}

/** Steam's own playtime totals, for everything it keeps one for. */
export function steamTotals(): SteamTotal[] {
	const list: SteamTotal[] = [];
	for (const app of w.appStore?.allApps ?? []) {
		const minutes = Number(app?.minutes_playtime_forever ?? 0);
		if (!(app?.appid > 0) || app.appid >= FIRST_SHORTCUT || !Number.isFinite(minutes)) continue;
		list.push({
			app: app.appid,
			name: app.display_name || `Game ${app.appid}`,
			minutes,
			recent: Number(app.minutes_playtime_last_two_weeks) || 0,
			lastPlayed: Number(app.rt_last_time_played) || 0,
		});
	}
	return list;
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
