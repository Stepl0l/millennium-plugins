import { Navigation } from 'millennium';

const w = window as any;
const GAME = 1;
const SHORTCUT = 1073741824;

export interface Game {
	id: number;
	name: string;
	sortName: string;
	minutes: number;
	/** Unix seconds, or 0 when never played. */
	last: number;
	installed: boolean;
	/** Bytes on disk, or 0 when Steam doesn't say. */
	size: number;
	shortcut: boolean;
	/** Cover addresses, best first. */
	covers: string[];
}

/** One game's odd data must not empty the whole shelf. */
function attempt<T>(read: () => T, fallback: T): T {
	try {
		return read() ?? fallback;
	} catch {
		return fallback;
	}
}

export function readGames(): Game[] {
	const store = w.appStore;
	const apps: any[] = attempt(() => store.allApps, []);
	return apps
		.filter((app) => app && (app.app_type === GAME || app.app_type === SHORTCUT) && !attempt(() => w.collectionStore.BIsHidden(app.appid), false))
		.map((app) => {
			const shortcut = app.app_type === SHORTCUT;
			const last = Number(app.rt_last_time_played) || 0;
			const custom: string[] = attempt(() => store.GetCustomVerticalCapsuleURLs(app), []);
			const stock: string[] = shortcut
				? []
				: [...attempt<string[]>(() => store.GetCachedVerticalCapsuleURL(app), []), attempt<string>(() => store.GetVerticalCapsuleURLForApp(app), '')];
			return {
				id: app.appid,
				name: app.display_name || `Game ${app.appid}`,
				sortName: app.sort_as || app.display_name || '',
				minutes: Number(app.minutes_playtime_forever) || 0,
				// Steam uses tiny values for "long ago, date unknown".
				last: last > 31536000 ? last : 0,
				installed: shortcut || !!(app.local_per_client_data?.installed ?? app.installed),
				size: Number(app.size_on_disk) || 0,
				shortcut,
				covers: [...custom, ...stock].filter(Boolean),
			};
		});
}

export function play(game: Game): void {
	const gameId = w.appStore?.GetAppOverviewByAppID?.(game.id)?.GetGameID?.() ?? String(game.id);
	w.SteamClient.Apps.RunGame(gameId, '', -1, 100);
}

export function install(game: Game): void {
	w.SteamClient.Installs.OpenInstallWizard([game.id]);
}

export function openGamePage(game: Game): void {
	Navigation.Navigate(`/library/app/${game.id}`);
}
