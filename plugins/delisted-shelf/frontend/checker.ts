import { classify, needsSecondLook, withOtherCountry, type Memory, type Status, type StoreItem, type Verdict } from './classify';
import { steamCountry } from './steam';

const RESULTS_KEY = 'delisted-shelf-results';
const COUNTRY_KEY = 'delisted-shelf-country';
const BATCH = 100;
const PAUSE_MS = 2000; // Be gentle with Steam between requests.
const STALE_SECONDS = 30 * 24 * 60 * 60;

export interface Entry extends Verdict {
	/** When it was checked, in Unix seconds. */
	at: number;
}

export interface State {
	country: string;
	results: Record<string, Entry>;
	running: boolean;
	done: number;
	total: number;
	message: string;
}

const now = () => Math.floor(Date.now() / 1000);

function loadResults(country: string): Record<string, Entry> {
	try {
		const saved = JSON.parse(localStorage.getItem(RESULTS_KEY) ?? 'null');
		// Results from another country would be misleading.
		if (saved?.v !== 1 || saved.country !== country || typeof saved.results !== 'object' || !saved.results) return {};
		return saved.results;
	} catch {
		return {}; // Damaged: check again.
	}
}

function chosenCountry(): string {
	const chosen = localStorage.getItem(COUNTRY_KEY) ?? '';
	return /^[A-Z]{2}$/.test(chosen) ? chosen : steamCountry();
}

let state: State = { country: '', results: {}, running: false, done: 0, total: 0, message: '' };
let loadedFor: string | undefined;
let run = 0; // Changes to stop the current check.
const listeners = new Set<() => void>();

function update(change: Partial<State>): void {
	state = { ...state, ...change };
	listeners.forEach((listener) => listener());
}

export const getState = () => state;

export function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

/** Reads the saved results, once per country. Steam may not know the country yet at start-up, so this is called again later. */
export function load(): void {
	if (state.running) return;
	const country = chosenCountry();
	if (country === loadedFor) return;
	loadedFor = country;
	update({ country, results: loadResults(country) });
}

export function setCountry(country: string): void {
	if (state.running || !/^[A-Z]{2}$/.test(country) || country === state.country) return;
	localStorage.setItem(COUNTRY_KEY, country);
	update({ message: '' });
	load();
}

export function statusOf(id: number): Status | 'not-checked' {
	return state.results[id]?.status ?? 'not-checked';
}

export function isStale(entry: Entry | undefined): boolean {
	return !entry || !(now() - entry.at < STALE_SECONDS);
}

async function ask(ids: number[], country: string): Promise<Map<number, StoreItem>> {
	const reply: any = await backend.get_store_items(ids.join(','), country);
	const data = typeof reply === 'string' ? JSON.parse(reply) : reply;
	if (data?.error) throw new Error(data.error);
	const items = data?.response?.store_items;
	if (!Array.isArray(items)) throw new Error('unreadable');
	return new Map(items.map((item: StoreItem) => [item.id, item]));
}

function explain(error: unknown): string {
	const reason = (error as Error)?.message;
	if (reason === 'offline') return "Couldn't reach Steam. Check your connection, then press the button to carry on.";
	if (reason === 'busy') return 'Steam is busy or asked us to slow down. Wait a while, then press the button to carry on.';
	return "Steam's answer couldn't be read. Try again later; what was found so far is kept.";
}

/** Checks games that were never checked, or not for 30 days. Safe to stop and carry on later. */
export async function check(games: { id: number; memory: Memory }[]): Promise<void> {
	if (state.running) return;
	const { country } = state;
	if (!country) return update({ message: 'Type your country first, as two letters.' });
	const todo = games.filter((game) => isStale(state.results[game.id]));
	if (!todo.length) return update({ message: 'Everything was checked in the last 30 days.' });

	const mine = ++run;
	const stopped = () => mine !== run;
	const pause = () => new Promise((done) => setTimeout(done, PAUSE_MS));
	const other = country === 'US' ? 'GB' : 'US';
	let missed = 0;
	update({ running: true, done: 0, total: todo.length, message: '' });
	try {
		for (let start = 0; start < todo.length; start += BATCH) {
			if (start) await pause();
			if (stopped()) return;
			const batch = todo.slice(start, start + BATCH);
			const home = await ask(batch.map((game) => game.id), country);
			const found = new Map<number, Verdict>();
			for (const game of batch) {
				const item = home.get(game.id);
				const verdict = item && classify(item, game.memory);
				if (verdict) found.set(game.id, verdict);
			}
			const doubtful = batch.filter((game) => found.has(game.id) && needsSecondLook(found.get(game.id)!));
			if (doubtful.length) {
				await pause();
				if (stopped()) return;
				const abroad = await ask(doubtful.map((game) => game.id), other);
				for (const game of doubtful) {
					const item = abroad.get(game.id);
					// Without the second answer the first can't be trusted, so leave it for next time.
					if (!item) found.delete(game.id);
					else found.set(game.id, withOtherCountry(found.get(game.id)!, classify(item, game.memory)));
				}
			}
			if (stopped()) return;
			missed += batch.length - found.size;
			const results = { ...state.results };
			found.forEach((verdict, id) => (results[id] = { ...verdict, at: now() }));
			update({ results, done: start + batch.length });
			localStorage.setItem(RESULTS_KEY, JSON.stringify({ v: 1, country, results }));
		}
		update({ message: missed ? `Done, but Steam gave no answer for ${missed}. Press the button to try those again.` : 'Done.' });
	} catch (error) {
		console.error('[Delisted Shelf] Check stopped:', String(error));
		if (!stopped()) update({ message: explain(error) });
	} finally {
		if (!stopped()) update({ running: false });
	}
}

export function cancel(): void {
	if (!state.running) return;
	run++;
	update({ running: false, message: 'Stopped. What was found so far is kept.' });
}
