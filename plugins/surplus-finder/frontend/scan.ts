// Reads the inventory page by page, only when asked, and keeps the last result. It lives outside the settings page,
// so closing that page does not lose a check that is under way.
import { ChangedFormat, findSets, findSurplus, gamesNearSet, gamesWithCards, groupItems, type CardSet, type Page, type Surplus } from './inventory';
import { badgeLevels, cardList, clientPage, language, publicPage, steamId, SteamProblem, type Problem } from './steam';

export interface Result {
	/** When the check finished, in milliseconds. */
	date: number;
	/** Items read in total, of any kind. */
	read: number;
	/** Items Steam sent no usable description for. */
	unknown: number;
	/** Games with cards, and how many of their badge levels could not be read. */
	games: number;
	unreadGames: number;
	items: Surplus[];
	/** Badges that can be made, or are one card short. Left out of results saved by older versions. */
	sets?: CardSet[];
	/** Games whose card list could not be read. */
	unreadSets?: number;
}
export interface State {
	progress?: string;
	problem?: string;
	note?: string;
	result?: Result;
}

const PAGE_PAUSE = 1500;
const BADGE_PAUSE = 250;
const LIMIT_WAITS = [15_000, 45_000, 90_000];
const BUSY_WAITS = [3_000, 10_000];
const MAX_PAGES = 500;
const BADGE_FAILURES = 3;
const STORE = 'surplus-finder.result.';
let loadedFor: string | undefined;

const CHANGED = "Steam's reply was not in the form this plugin knows, so it was not used. Steam may have changed something; the plugin needs an update.";
const TEXT: Record<Problem, string> = {
	limited: 'Steam is asking for fewer requests. Wait a while, then try again.',
	busy: 'Steam had a problem and did not send the inventory. Try again later.',
	offline: 'Steam could not be reached. Check that you are online and signed in, then try again.',
	private:
		"Steam didn't let this plugin read your inventory. The Steam client gave no answer the plugin could use, and the other way only works while your inventory is public. You can choose who sees it in your Steam profile, under Privacy Settings.",
	changed: CHANGED,
	unavailable: "This version of Steam doesn't let the plugin read your inventory.",
	restart: 'Surplus Finder needs a full restart: choose Steam > Exit, then open Steam again.',
	'signed-out': 'Nobody is signed in to Steam, so there is no inventory to check.',
};

let state: State = {};
let running: AbortController | undefined;
const listeners = new Set<() => void>();

export const getState = () => state;
export function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => void listeners.delete(listener);
}
function show(change: State): void {
	state = change;
	listeners.forEach((listener) => listener());
}

/** Loads the saved result for the user who is signed in. */
export function load(): void {
	if (running) return;
	loadedFor = steamId();
	let result: Result | undefined;
	try {
		const saved = JSON.parse(localStorage.getItem(STORE + steamId()) ?? 'null');
		if (steamId() && Array.isArray(saved?.items) && saved.date > 0 && saved.items.every((item: Surplus) => Array.isArray(item.copies))) result = saved;
	} catch {
		// A damaged copy is ignored; the next check replaces it.
	}
	show({ result });
}

let wanted = false;
/** Makes the inventory page start with the spares when it opens next. */
export const wantSpares = () => void (wanted = true);

let selling = '';
/** Makes the inventory page open Steam's sell window for this kind of item when it opens next. */
export function wantSell(classid: string): void {
	wanted = true;
	selling = classid;
}

/** What the script in Steam's inventory page shows. */
export function forInventory(): State & { steamId: string; open: boolean; sell: string } {
	if (loadedFor !== steamId()) load();
	const open = wanted;
	const sell = selling;
	wanted = false;
	selling = '';
	return { ...state, steamId: steamId(), open, sell };
}

class Cancelled extends Error {}

function wait(ms: number, signal: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal.aborted) return reject(new Cancelled());
		const stop = () => (clearTimeout(timer), reject(new Cancelled()));
		const timer = setTimeout(() => (signal.removeEventListener('abort', stop), resolve()), ms);
		signal.addEventListener('abort', stop, { once: true });
	});
}

/** Lets Cancel take effect at once, even while waiting for a reply. */
function orCancel<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
	return new Promise((resolve, reject) => {
		const stop = () => reject(new Cancelled());
		if (signal.aborted) stop();
		signal.addEventListener('abort', stop, { once: true });
		work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
	});
}

/** Tries again after a pause if Steam is busy or asks for fewer requests, then gives up. */
async function patiently<T>(work: () => Promise<T>, signal: AbortSignal, progress: (text: string) => void): Promise<T> {
	const waits = { limited: [...LIMIT_WAITS], busy: [...BUSY_WAITS] };
	for (;;) {
		try {
			return await orCancel(work(), signal);
		} catch (error) {
			const kind = error instanceof SteamProblem ? error.kind : undefined;
			const pause = kind === 'limited' || kind === 'busy' ? waits[kind].shift() : undefined;
			if (pause === undefined) throw error;
			progress(kind === 'limited' ? `Steam asked to slow down. Trying again in ${pause / 1000} seconds…` : 'Steam is busy. Trying again…');
			await wait(pause, signal);
		}
	}
}

type ReadPage = (id: string, lang: string, after: string) => Promise<Page>;

async function readAll(read: ReadPage, id: string, lang: string, signal: AbortSignal, progress: (text: string) => void): Promise<Page[]> {
	const pages: Page[] = [];
	const used = new Set<string>();
	let after = '';
	let count = 0;
	progress('Reading your inventory…');
	for (;;) {
		const page = await patiently(() => read(id, lang, after), signal, progress);
		pages.push(page);
		count += page.assets.length;
		if (!page.more) return pages;
		// Without a new place to continue from, this would never end.
		if (!page.last || used.has(page.last) || pages.length >= MAX_PAGES) throw new ChangedFormat('paging does not move on');
		used.add((after = page.last));
		progress(`Reading your inventory: ${count.toLocaleString()} of ${Math.max(page.total, count).toLocaleString()} items…`);
		await wait(PAGE_PAUSE, signal);
	}
}

/** Steam's client first. If that does not work here, the public address. */
async function readInventory(id: string, lang: string, signal: AbortSignal, progress: (text: string) => void): Promise<Page[]> {
	try {
		return await readAll(clientPage, id, lang, signal, progress);
	} catch (error) {
		const kind = error instanceof SteamProblem ? error.kind : undefined;
		if (error instanceof Cancelled || kind === 'offline' || kind === 'limited') throw error;
		console.warn('[Surplus Finder] The Steam client did not give the inventory, trying the public address:', String(error));
	}
	return readAll(publicPage, id, lang, signal, progress);
}

/** Asks something about each game in turn. Games that could not be read are left out. */
async function eachGame<T>(games: number[], what: string, ask: (appid: number) => Promise<T>, signal: AbortSignal, progress: (text: string) => void): Promise<Map<number, T>> {
	const found = new Map<number, T>();
	let failures = 0;
	for (const [index, appid] of games.entries()) {
		progress(`Checking ${what}: ${index + 1} of ${games.length} games…`);
		try {
			found.set(appid, await patiently(() => ask(appid), signal, progress));
			failures = 0;
		} catch (error) {
			if (error instanceof Cancelled) throw error;
			console.warn(`[Surplus Finder] No ${what} for ${appid}:`, String(error));
			// If several fail in a row, the rest will too.
			if (++failures >= BADGE_FAILURES) break;
		}
		await wait(BADGE_PAUSE, signal);
	}
	return found;
}

export function cancel(): void {
	running?.abort();
}

export async function check(): Promise<void> {
	if (running) return;
	const { signal } = (running = new AbortController());
	const before = state.result;
	const progress = (text: string) => !signal.aborted && show({ result: before, progress: text });
	try {
		const id = steamId();
		if (!id) throw new SteamProblem('signed-out');
		const pages = await readInventory(id, await language(), signal, progress);
		const { items, read, unknown } = groupItems(pages);
		const games = gamesWithCards(items);
		const levels = await eachGame(games, 'badge levels', badgeLevels, signal, progress);
		const near = gamesNearSet(items, levels);
		const lists = await eachGame(near, 'card sets', cardList, signal, progress);
		const sets = findSets(items, levels, lists);
		const result: Result = {
			date: Date.now(),
			read,
			unknown,
			games: games.length,
			unreadGames: games.length - levels.size,
			items: findSurplus(items, levels, sets),
			sets,
			unreadSets: near.length - lists.size,
		};
		let note: string | undefined;
		try {
			localStorage.setItem(STORE + id, JSON.stringify(result));
		} catch {
			note = "There was no room to save this list, so it will be gone after Steam restarts.";
		}
		show({ result, note });
	} catch (error) {
		if (error instanceof Cancelled) show({ result: before, note: 'Check cancelled.' });
		else {
			console.error('[Surplus Finder] Check failed:', String(error));
			const text =
				error instanceof SteamProblem ? TEXT[error.kind] : error instanceof ChangedFormat ? CHANGED : `Something went wrong: ${(error as Error)?.message ?? error}`;
			show({ result: before, problem: text });
		}
	} finally {
		running = undefined;
	}
}
