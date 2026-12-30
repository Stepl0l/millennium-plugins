// The few Steam client internals this plugin relies on, kept in one place because a Steam update may change them.
import type { Memory } from './classify';

const w = window as any;
const GAME = 1;

export interface Game {
	id: number;
	name: string;
	sort: string;
	minutes: number;
	installed: boolean;
	/** Borrowed from a family member. */
	shared: boolean;
	memory: Memory;
	app: any;
}

/** Games on this account and those shared by family. Leaves out tools, demos, betas and non-Steam games. */
export function libraryGames(): Game[] {
	const games: Game[] = [];
	for (const app of w.appStore?.allApps ?? []) {
		if (app.app_type !== GAME || app.BIsModOrShortcut?.() || !app.BIsOwned?.()) continue; // Steam counts shared games as owned too.
		const released = Number(app.rt_steam_release_date) || 0;
		games.push({
			id: app.appid,
			name: app.display_name || `Game ${app.appid}`,
			sort: (app.sort_as || app.display_name || '').toLowerCase(),
			minutes: app.minutes_playtime_forever ?? 0,
			installed: !!app.local_per_client_data?.installed,
			shared: !!app.owner_account_id,
			memory: {
				reviewed: !!(app.review_percentage_with_bombs || app.review_percentage_without_bombs || app.metacritic_score),
				released: released > 0 && released < Date.now() / 1000,
			},
			app,
		});
	}
	return games.sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0));
}

export function coverUrls(app: any): string[] {
	const urls = [w.appStore?.GetCachedVerticalCapsuleURL?.(app), w.appStore?.GetVerticalCapsuleURLForApp?.(app)];
	return [...new Set(urls.flat())].filter((url): url is string => typeof url === 'string' && url !== '');
}

/** The country Steam sees, as two capital letters, or '' if unknown. */
export function steamCountry(): string {
	const country = w.App?.cm?.m_strIPCountry;
	return /^[A-Z]{2}$/.test(country ?? '') ? country : '';
}

export function openGamePage(id: number): void {
	w.SteamClient.URL.ExecuteSteamURL(`steam://nav/games/details/${id}`);
}
