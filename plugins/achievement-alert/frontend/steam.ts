// The few Steam client internals this plugin relies on, kept in one place
// because a Steam update may change them. Everything here only reads.
import { readList, type Achievement, type Progress } from './core';

const w = window as any;
const ANSWER_MS = 15000;
const POLL_MS = 250;

export const PAGE = '/achievement-alert';

const overview = (appid: number) => w.appStore?.GetAppOverviewByAppID?.(appid);

export const appName = (appid: number): string => overview(appid)?.display_name ?? '';

export const inLibrary = (appid: number): boolean => !!overview(appid);

/** The signed-in account's number, or '' if unknown. */
export function accountId(): string {
	const steamId = w.App?.m_CurrentUser?.strSteamID;
	if (!/^\d{17}$/.test(steamId ?? '')) return '';
	return (BigInt(steamId) - BigInt('76561197960265728')).toString();
}

// Steam's own table of achievement progress for the whole library, installed or not.
const entries = (): Map<number, any> | undefined => w.appAchievementProgressCache?.m_achievementProgress?.mapCache;

export function progressOf(appid: number): Progress | undefined {
	const entry = entries()?.get(appid);
	if (!Number.isFinite(entry?.total) || !Number.isFinite(entry?.unlocked)) return undefined;
	return { total: entry.total, unlocked: entry.unlocked };
}

/** Every game Steam's table knows, as [appid, progress]. */
export function allProgress(): [number, Progress][] {
	return [...(entries()?.keys() ?? [])].flatMap((id): [number, Progress][] => {
		const progress = progressOf(id);
		return progress ? [[id, progress]] : [];
	});
}

/** Played games that Steam's table is missing, or has not updated since they were last played. */
export function unknownGames(limit: number): number[] {
	const out: number[] = [];
	for (const app of w.appStore?.allApps ?? []) {
		if (out.length >= limit) break;
		if (app.app_type !== 1 || !(app.minutes_playtime_forever > 0)) continue;
		const entry = entries()?.get(app.appid);
		if (!entry || app.rt_last_time_played > entry.cache_time) out.push(app.appid);
	}
	return out;
}

/**
 * Asks Steam to update these games in its table, in one request, as its library does after you play.
 * Returns the ones that were updated.
 */
export async function refreshProgress(appids: number[]): Promise<Set<number>> {
	const fresh = new Set<number>();
	const cache = w.appAchievementProgressCache;
	if (typeof cache?.QueueCacheUpdate !== 'function') return fresh;
	// Steam trips over games that have left the library.
	const ids = appids.filter(inLibrary);
	const before = new Map(ids.map((id) => [id, entries()?.get(id)]));
	ids.forEach((id) => cache.QueueCacheUpdate(id));
	for (let waited = 0; waited < ANSWER_MS && fresh.size < ids.length; waited += POLL_MS) {
		await new Promise((done) => setTimeout(done, POLL_MS));
		// Steam replaces an entry when it gets an answer.
		for (const id of ids) {
			const now = entries()?.get(id);
			if (now && now !== before.get(id)) fresh.add(id);
		}
	}
	// If the request failed, Steam keeps these queued and would ignore the next try.
	for (const id of ids) if (!fresh.has(id)) cache.m_mapQueuedCacheMisses?.delete?.(id);
	return fresh;
}

export async function readAchievements(appid: number): Promise<Achievement[] | undefined> {
	let timer: number | undefined;
	try {
		return readList(
			await Promise.race([
				w.SteamClient.Apps.GetMyAchievementsForApp(String(appid)),
				new Promise((done) => (timer = window.setTimeout(done, ANSWER_MS))),
			]),
		);
	} catch (error) {
		console.warn('[Achievement Alert] Steam could not list achievements:', String(error));
		return undefined;
	} finally {
		window.clearTimeout(timer);
	}
}

export function openGame(appid: number): void {
	w.SteamClient.URL.ExecuteSteamURL(`steam://nav/games/details/${appid}`);
}

export function openPage(): boolean {
	const history = w.MainWindowBrowserManager?.m_history;
	if (typeof history?.push !== 'function') return false;
	history.push(PAGE);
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
