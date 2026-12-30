import type { Game } from './library';

export type View = 'spines' | 'covers';
export type Sort = 'last' | 'minutes' | 'size' | 'name' | 'hue';

export function formatSize(bytes: number): string {
	const gb = bytes / 1024 ** 3;
	if (gb >= 1) return `${gb.toFixed(gb >= 10 ? 0 : 1)} GB`;
	return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

export function formatPlayed(minutes: number): string {
	if (!minutes) return 'Not played yet';
	if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} played`;
	const hours = minutes / 60;
	return `${hours.toLocaleString(undefined, { maximumFractionDigits: hours < 100 ? 1 : 0 })} hours played`;
}

/** Thicker boxes for games played more: 26 to 52 pixels. */
export function spineWidth(game: Game): number {
	return Math.round(26 + Math.min(26, Math.sqrt(game.minutes / 60) * 1.9));
}

export function arrange(games: Game[], sort: Sort, search: string, installedOnly: boolean, hueOf: (id: number) => number): Game[] {
	const wanted = search.trim().toLocaleLowerCase();
	const byName = (a: Game, b: Game) => a.sortName.localeCompare(b.sortName, undefined, { numeric: true, sensitivity: 'base' });
	const by: Record<Sort, (a: Game, b: Game) => number> = {
		last: (a, b) => b.last - a.last,
		minutes: (a, b) => b.minutes - a.minutes,
		size: (a, b) => (b.installed ? b.size : 0) - (a.installed ? a.size : 0),
		name: () => 0,
		hue: (a, b) => hueOf(a.id) - hueOf(b.id),
	};
	return games
		.filter((game) => (!installedOnly || game.installed) && (!wanted || game.name.toLocaleLowerCase().includes(wanted)))
		.sort((a, b) => by[sort](a, b) || byName(a, b));
}

/** Splits games into shelves no wider than `room`. */
export function shelves(games: Game[], view: View, room: number): Game[][] {
	const rows: Game[][] = [];
	let used = Infinity;
	for (const game of games) {
		const width = view === 'spines' ? spineWidth(game) + 3 : 156;
		if (used + width > room) {
			rows.push([]);
			used = 0;
		}
		rows[rows.length - 1].push(game);
		used += width;
	}
	return rows;
}
