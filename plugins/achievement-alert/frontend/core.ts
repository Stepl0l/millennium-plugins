// Decides what is new. No Steam calls here, so all of it can be tested.

export interface Achievement {
	id: string;
	name: string;
	description: string;
	hidden: boolean;
	achieved: boolean;
}

export interface Progress {
	unlocked: number;
	total: number;
}

export interface GameRecord {
	name: string;
	/** Every achievement ever seen, with its name. `gone` marks ones no longer in the game. */
	known: Record<string, { name: string; gone?: true }>;
	/** When this plugin first saw the game at 100%, and when it last got a full answer about it. */
	since: number;
	checked: number;
	/** Steam's own total, as far as it has been explained by alerts. Never goes down. */
	steamTotal: number;
	/** Listed ones that Steam's total does not include yet. They explain it if the total grows later. */
	ahead: number;
	/** Old ones that were missing from the list at the start; they are not new when they turn up. */
	behind: number;
	/** Steam's total grew but the list did not; waiting to see if that lasts. */
	pending?: { total: number; at: number };
}

export interface NewItem {
	id: string;
	name: string;
	description: string;
	hidden: boolean;
}

export interface Alert {
	id: string;
	appid: number;
	name: string;
	found: number;
	/** How many are new. Can be more than `items` while Steam has not listed them yet. */
	count: number;
	items: NewItem[];
	seen: boolean;
}

export interface State {
	version: 1;
	games: Record<string, GameRecord>;
	alerts: Alert[];
	/** Finished games whose numbers do not agree yet. */
	waiting: Record<string, { listed: number; total: number; at: number }>;
}

/** `late`: Steam had no full answer, so nothing was concluded. */
export type Outcome = 'same' | 'new' | 'added' | 'waiting' | 'unfinished' | 'late';

export const CONFIRM_MS = 60 * 60 * 1000;
const MAX_ALERTS = 200;

export const emptyState = (): State => ({ version: 1, games: {}, alerts: [], waiting: {} });

const isObject = (value: any): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value);
const count = (value: any) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
const text = (value: any) => (typeof value === 'string' ? value : '');

/** Sets an entry, even if its identifier is a name JavaScript treats specially, such as "__proto__". */
function put(known: GameRecord['known'], id: string, value: { name: string; gone?: true }): void {
	Object.defineProperty(known, id, { value, enumerable: true, configurable: true, writable: true });
}

/** Keeps what is usable of a saved record and drops the rest. */
export function cleanState(raw: any): State {
	const state = emptyState();
	if (!isObject(raw)) return state;
	for (const [appid, game] of Object.entries(isObject(raw.games) ? raw.games : {})) {
		if (!/^\d+$/.test(appid) || !isObject(game) || !isObject(game.known)) continue;
		const known: GameRecord['known'] = {};
		for (const [id, entry] of Object.entries(game.known)) {
			if (isObject(entry)) put(known, id, { name: text(entry.name), ...(entry.gone ? { gone: true as const } : {}) });
		}
		// Without achievements, everything would look new.
		if (!Object.keys(known).length) continue;
		const pending = isObject(game.pending) ? { total: count(game.pending.total), at: count(game.pending.at) } : undefined;
		state.games[appid] = {
			name: text(game.name),
			known,
			since: count(game.since),
			checked: count(game.checked),
			steamTotal: count(game.steamTotal) || Object.keys(known).length,
			ahead: count(game.ahead),
			behind: count(game.behind),
			...(pending ? { pending } : {}),
		};
	}
	for (const alert of Array.isArray(raw.alerts) ? raw.alerts : []) {
		if (!isObject(alert) || !text(alert.id) || !count(alert.appid)) continue;
		const items = (Array.isArray(alert.items) ? alert.items : []).filter(isObject).map((item) => ({
			id: text(item.id),
			name: text(item.name),
			description: text(item.description),
			hidden: item.hidden === true,
		}));
		state.alerts.push({
			id: alert.id,
			appid: count(alert.appid),
			name: text(alert.name),
			found: count(alert.found),
			count: Math.max(count(alert.count), items.length),
			items,
			seen: alert.seen === true,
		});
	}
	for (const [appid, entry] of Object.entries(isObject(raw.waiting) ? raw.waiting : {})) {
		if (/^\d+$/.test(appid) && isObject(entry)) {
			state.waiting[appid] = { listed: count(entry.listed), total: count(entry.total), at: count(entry.at) };
		}
	}
	return state;
}

/** Reads Steam's answer. Undefined unless it is a whole, sensible list. */
export function readList(reply: any): Achievement[] | undefined {
	const raw = reply?.result === 1 ? reply.data?.rgAchievements : undefined;
	if (!Array.isArray(raw) || raw.length === 0) return undefined;
	const ids = new Set<string>();
	const list: Achievement[] = [];
	for (const item of raw) {
		const id = item?.strID;
		if (typeof id !== 'string' || !id || ids.has(id) || typeof item.bAchieved !== 'boolean') return undefined;
		ids.add(id);
		list.push({
			id,
			name: text(item.strName),
			description: text(item.strDescription),
			hidden: item.bHidden === true,
			achieved: item.bAchieved,
		});
	}
	return list;
}

export const isFinished = (progress?: Progress) => !!progress && progress.total > 0 && progress.unlocked >= progress.total;

export const gameSize = (game: GameRecord) => Object.values(game.known).filter((entry) => !entry.gone).length;

const own = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key);
const sameName = (a: string, b: string) => a.trim() !== '' && a.trim().toLowerCase() === b.trim().toLowerCase();

/** What the list has that the record does not, leaving out renamed ones. Undefined if the list looks incomplete. */
export function findNew(game: GameRecord, list: Achievement[], freshTotal?: number): { items: Achievement[]; old: number } | undefined {
	const listed = new Set(list.map((item) => item.id));
	const missing = Object.keys(game.known).filter((id) => !game.known[id].gone && !listed.has(id));
	// Some are gone. Believe that only if Steam's current total does not ask for more than were listed.
	if (missing.length && (freshTotal === undefined || list.length < freshTotal)) return undefined;

	const free = new Set(Object.keys(game.known).filter((id) => !listed.has(id)));
	let unnamed = missing.length;
	let old = 0;
	let candidates = list.filter((item) => !own(game.known, item.id));
	// The same name under a new identifier is a rename.
	candidates = candidates.filter((item) => {
		const before = [...free].find((id) => sameName(game.known[id].name, item.name));
		if (before === undefined) return true;
		free.delete(before);
		if (missing.includes(before)) unnamed--;
		return false;
	});
	const items = candidates.filter((item) => {
		if (!item.achieved) return true;
		// Already unlocked and taking the place of one that went away: also a rename.
		if (unnamed > 0) return unnamed--, false;
		if (old < game.behind) return old++, false;
		return true;
	});
	return { items, old };
}

function learn(game: GameRecord, list: Achievement[]): void {
	const listed = new Set(list.map((item) => item.id));
	for (const [id, entry] of Object.entries(game.known)) if (!listed.has(id)) entry.gone = true;
	for (const item of list) {
		put(game.known, item.id, { name: item.hidden && !item.achieved ? '' : item.name });
	}
}

const toItem = (item: Achievement): NewItem => {
	const secret = item.hidden && !item.achieved;
	return { id: item.id, name: secret ? '' : item.name, description: secret ? '' : item.description, hidden: secret };
};

function addAlert(state: State, appid: number, name: string, items: NewItem[], total: number, now: number): void {
	state.alerts.unshift({ id: `${appid}-${now}-${state.alerts.length}`, appid, name, found: now, count: total, items, seen: false });
	// Make room by forgetting the oldest ones the user has seen.
	for (let i = state.alerts.length - 1; i >= 0 && state.alerts.length > MAX_ALERTS; i--) {
		if (state.alerts[i].seen) state.alerts.splice(i, 1);
	}
}

export interface CheckInput {
	appid: number;
	name: string;
	/** What Steam last knew, and whether it was fetched just now. */
	progress?: Progress;
	fresh: boolean;
	now: number;
	/** Reads the game's list from Steam. */
	read(): Promise<Achievement[] | undefined>;
	/** Waits a little before the second read. */
	pause(): Promise<void>;
}

const sameIds = (a: Achievement[], b: Achievement[]) => {
	const ids = new Set(a.map((item) => item.id));
	return a.length === b.length && b.every((item) => ids.has(item.id));
};

/** Checks one game and updates the record. */
export async function checkGame(state: State, input: CheckInput): Promise<Outcome> {
	const game = own(state.games, String(input.appid)) ? state.games[input.appid] : undefined;
	return game ? checkTracked(state, game, input) : startTracking(state, input);
}

async function startTracking(state: State, { appid, name, progress, fresh, now, read, pause }: CheckInput): Promise<Outcome> {
	if (!progress || !isFinished(progress)) {
		delete state.waiting[appid];
		return 'unfinished';
	}
	const first = await read();
	if (!first) return 'late';
	await pause();
	const list = await read();
	if (!list || !sameIds(first, list)) return 'late';

	if (list.length !== progress.total || !list.every((item) => item.achieved)) {
		// Steam's two answers differ. That can be a delay, so start only once it has stayed the same.
		if (!fresh) return 'late';
		const before = state.waiting[appid];
		if (!before || before.listed !== list.length || before.total !== progress.total) {
			state.waiting[appid] = { listed: list.length, total: progress.total, at: now };
			return 'waiting';
		}
		if (now - before.at < CONFIRM_MS) return 'waiting';
	}
	delete state.waiting[appid];
	const game: GameRecord = {
		name,
		known: {},
		since: now,
		checked: now,
		steamTotal: progress.total,
		ahead: Math.max(0, list.length - progress.total),
		behind: Math.max(0, progress.total - list.length),
	};
	learn(game, list);
	state.games[appid] = game;
	return 'added';
}

async function checkTracked(state: State, game: GameRecord, input: CheckInput): Promise<Outcome> {
	const { appid, now, fresh } = input;
	const total = fresh && input.progress?.total ? input.progress.total : undefined;
	let list = await input.read();
	if (!list) return 'late';
	let found = findNew(game, list, total);
	if (!found) return 'late';
	const missing = Object.keys(game.known).some((id) => !game.known[id].gone && !list!.some((item) => item.id === id));
	if (missing || list.some((item) => !own(game.known, item.id))) {
		await input.pause();
		const again = await input.read();
		if (!again || !sameIds(list, again)) return 'late';
		list = again;
		found = findNew(game, list, total);
		if (!found) return 'late';
	}

	if (input.name) game.name = input.name;
	let outcome: Outcome = 'same';
	learn(game, list);
	game.behind -= found.old;
	let items = found.items.map(toItem);

	// Fill in an earlier alert that only had a number.
	const open = state.alerts.find((alert) => alert.appid === appid && alert.items.length < alert.count);
	if (open && items.length) {
		open.items.push(...items.splice(0, open.count - open.items.length));
	}
	if (items.length) {
		addAlert(state, appid, game.name, items, items.length, now);
		game.ahead += items.length;
		outcome = 'new';
	}

	if (total !== undefined) {
		let growth = total - game.steamTotal;
		if (growth > 0) {
			const explained = Math.min(growth, game.ahead);
			game.steamTotal += explained;
			game.ahead -= explained;
			growth -= explained;
		}
		if (growth <= 0) {
			delete game.pending;
		} else if (!game.pending) {
			game.pending = { total, at: now };
		} else if (now - game.pending.at >= CONFIRM_MS) {
			// It lasted, but the list still has not caught up: report the number alone.
			const sure = Math.min(total, game.pending.total) - game.steamTotal;
			if (sure > 0) {
				addAlert(state, appid, game.name, [], sure, now);
				game.steamTotal += sure;
				outcome = 'new';
			}
			delete game.pending;
		}
		game.checked = now;
	}
	// Without a fresh total this was only half an answer, unless it already found something.
	return total === undefined && outcome === 'same' ? 'late' : outcome;
}

/** Which games to look at next: some finished ones not followed yet, then those checked longest ago. */
export function pickGames(state: State, finished: number[], tried: Map<number, number>, limit: number): number[] {
	const oldest = (time: (id: number) => number) => (a: number, b: number) => time(a) - time(b);
	const last = (id: number) => Math.max(tried.get(id) ?? 0, state.games[id]?.checked ?? 0);
	const fresh = finished.filter((id) => !own(state.games, String(id))).sort(oldest(last));
	const known = Object.keys(state.games).map(Number).sort(oldest(last));
	const starters = fresh.slice(0, Math.max(Math.ceil(limit / 2), limit - known.length));
	return [...starters, ...known.slice(0, limit - starters.length)];
}

export const itemTitle = (item: NewItem) => (item.hidden ? 'Hidden achievement' : item.name || 'Achievement without a name');

export const newText = (n: number) => `${n} new achievement${n === 1 ? '' : 's'}`;

/** The words for the message box about alerts just found. */
export function messageFor(alerts: Alert[]): { title: string; body: string } | undefined {
	if (!alerts.length) return undefined;
	if (alerts.length > 1) {
		const names = alerts.slice(0, 3).map((alert) => alert.name);
		const more = alerts.length - names.length;
		return {
			title: `${alerts.length} finished games have new achievements`,
			body: names.join(', ') + (more ? ` and ${more} more` : ''),
		};
	}
	const [alert] = alerts;
	const titles = alert.items.slice(0, 3).map(itemTitle);
	const more = alert.count - titles.length;
	return {
		title: `${alert.name}: ${newText(alert.count)}`,
		body: titles.length ? titles.join(', ') + (more > 0 ? ` and ${more} more` : '') : 'Steam has not listed their names yet.',
	};
}
