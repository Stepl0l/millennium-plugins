import { useEffect, useState } from 'react';
import { checkGame, cleanState, emptyState, isFinished, messageFor, pickGames, type State } from './core';
import { clearMessage, notify } from './message';
import * as steam from './steam';
import { needsRestart, RESTART_TEXT } from './version';

const ALERTS_KEY = 'achievement-alert.messages';
const BATCH = 5;
const LOOK_UP_AT_ONCE = 100;
const SCHEDULED_LIMIT = 20;

/** Waiting times, in one place so tests can shorten them. */
export const TIMES = { first: 60_000, every: 4 * 60 * 60_000, betweenGames: 1000, secondRead: 4000 };

export interface View {
	state: State;
	folder?: string;
	/** Set while a check runs. */
	progress?: string;
	/** How the last check went, or what is wrong. */
	note?: string;
	problem?: string;
}

let view: View = { state: emptyState() };
let account = '';
let loaded = false;
let running: Promise<void> | undefined;
let generation = 0; // Goes up when the plugin stops, so old work ends itself.
const tried = new Map<number, number>();
const listeners = new Set<() => void>();

function update(change: Partial<View>): void {
	view = { ...view, ...change };
	listeners.forEach((listener) => listener());
}

export function useView(): View {
	const [, redraw] = useState(0);
	useEffect(() => {
		const listener = () => redraw((n) => n + 1);
		listeners.add(listener);
		listener();
		return () => {
			listeners.delete(listener);
		};
	}, []);
	return view;
}

export const messages = {
	get: () => localStorage.getItem(ALERTS_KEY) !== 'off',
	set: (on: boolean) => localStorage.setItem(ALERTS_KEY, on ? 'on' : 'off'),
};

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const parse = (reply: unknown): any => (typeof reply === 'string' ? JSON.parse(reply) : reply);

const LOAD_PROBLEMS: Record<string, string> = {
	unreadable: "The saved record is there but couldn't be opened, so nothing was checked. Close any program using it and try again.",
	restored: 'The saved record was damaged. An older copy was used instead.',
	damaged: 'The saved record was damaged and could not be repaired, so the list of finished games starts again. The damaged file is kept.',
};
const STARTING = 'Steam is still starting. Try again in a moment.';
const SAVE_PROBLEM = "The record couldn't be saved. Check that your Documents folder has space and can be written to.";

let loading: Promise<boolean> | undefined;
/** Loads the record once per account. Returns false, with the reason on show, if it is not safe to go on. */
export function load(): Promise<boolean> {
	// Shared, so that a check and the page never end up with two different copies.
	loading ??= loadRecord().finally(() => (loading = undefined));
	return loading;
}

async function loadRecord(): Promise<boolean> {
	const current = steam.accountId();
	if (!current) {
		update({ problem: STARTING });
		return false;
	}
	if (loaded && current === account) {
		if (view.problem === STARTING) update({ problem: undefined });
		return true;
	}
	if (await needsRestart()) {
		update({ problem: RESTART_TEXT });
		return false;
	}
	try {
		const reply = parse(await backend.load_record(current));
		if (!['ok', 'none', 'restored', 'damaged'].includes(reply.code)) {
			update({ problem: LOAD_PROBLEMS[reply.code] ?? "The saved record couldn't be read, so nothing was checked." });
			return false;
		}
		account = current;
		loaded = true;
		update({ state: cleanState(reply.record), folder: reply.folder, problem: LOAD_PROBLEMS[reply.code] });
		return true;
	} catch (error) {
		console.error('[Achievement Alert] Could not load the record:', String(error));
		update({ problem: "The saved record couldn't be read, so nothing was checked." });
		return false;
	}
}

async function save(): Promise<boolean> {
	try {
		if (parse(await backend.save_record(account, JSON.stringify(view.state))).code === 'ok') {
			if (view.problem === SAVE_PROBLEM) update({ problem: undefined });
			return true;
		}
	} catch (error) {
		console.error('[Achievement Alert] Could not save the record:', String(error));
	}
	update({ problem: SAVE_PROBLEM });
	return false;
}

/** Marks one alert as seen, or all of them. */
export async function markSeen(id?: string): Promise<void> {
	view.state.alerts.forEach((alert) => {
		if (!id || alert.id === id) alert.seen = true;
	});
	update({});
	await save();
}

/** Checks finished games. A scheduled check takes a small share of them; "Check now" takes them all. */
export function check(all: boolean): Promise<void> {
	running ??= run(all)
		.catch((error) => {
			console.error('[Achievement Alert] The check stopped:', error);
			update({ note: 'Something went wrong and the check stopped. Try again later.' });
		})
		.finally(() => {
			running = undefined;
			update({ progress: undefined });
		});
	return running;
}

async function run(all: boolean): Promise<void> {
	const mine = generation;
	update({ progress: 'Getting ready…', note: undefined });
	if (!(await load())) return;
	const { state } = view;
	const owner = account;
	const known = new Set(state.alerts.map((alert) => alert.id));

	update({ progress: 'Looking for finished games…' });
	await steam.refreshProgress(steam.unknownGames(LOOK_UP_AT_ONCE));
	const finished = steam
		.allProgress()
		.filter(([id, progress]) => isFinished(progress) && steam.inLibrary(id))
		.map(([id]) => id);
	const games = pickGames(state, finished, tried, all ? Infinity : SCHEDULED_LIMIT).filter(steam.inLibrary);

	let late = 0;
	let done = 0;
	for (let start = 0; start < games.length; start += BATCH) {
		if (mine !== generation) return;
		const batch = games.slice(start, start + BATCH);
		update({ progress: `Checking ${done + 1} of ${games.length}: ${steam.appName(batch[0])}` });
		const fresh = await steam.refreshProgress(batch);
		for (const appid of batch) {
			if (mine !== generation) return;
			// Another account signed in: this record is not theirs.
			if (steam.accountId() !== owner || account !== owner) throw new Error('the account changed');
			const name = steam.appName(appid);
			update({ progress: `Checking ${++done} of ${games.length}: ${name}` });
			tried.set(appid, Date.now());
			const outcome = await checkGame(state, {
				appid,
				name,
				progress: steam.progressOf(appid),
				fresh: fresh.has(appid),
				now: Date.now(),
				read: () => steam.readAchievements(appid),
				pause: () => wait(TIMES.secondRead),
			});
			if (outcome === 'late') late++;
			await wait(TIMES.betweenGames);
		}
		if (mine !== generation || !(await save())) break;
	}
	if (mine !== generation) return;

	const found = state.alerts.filter((alert) => !known.has(alert.id));
	const parts = [
		games.length ? `Checked ${games.length - late} of ${games.length} finished games` : 'No finished games found yet',
		...(found.length ? [`${found.length} with new achievements`] : games.length > late ? ['nothing new'] : []),
	];
	update({ note: `${parts.join(', ')}.${late ? ` Steam had no full answer for ${late}; they will be tried again.` : ''}` });

	const message = messages.get() ? messageFor(found) : undefined;
	if (message) {
		const only = found.length === 1 ? found[0].appid : undefined;
		notify(message.title, message.body, () => {
			if (!steam.openPage()) steam.openGame(only ?? found[0].appid);
		});
	}
}

/** Starts the regular checks. Returns a function that stops everything. */
export function start(): () => void {
	const first = window.setTimeout(() => check(false), TIMES.first);
	const regular = window.setInterval(() => check(false), TIMES.every);
	return () => {
		generation++;
		window.clearTimeout(first);
		window.clearInterval(regular);
		clearMessage();
	};
}
