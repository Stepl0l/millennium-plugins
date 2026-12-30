import { notify } from './message';
import { accountId, appName, onGameRunning } from './steam';
import { RESTART_TEXT } from './version';

export type Reason = 'before' | 'after' | 'manual' | 'restore';

export interface Backup {
	id: string;
	reason: Reason;
	created: number;
	files: number;
	bytes: number;
}

const AUTO_KEY = 'game-toolkit.auto-backup';
const SETTLE_MS = 5000;
const RETRY_MS = 15000;

export const RESULT_TEXT: Record<string, string> = {
	ok: 'Backed up',
	unchanged: 'Already backed up, nothing changed',
	empty: 'The save folder is empty',
	'no-saves': 'No saves or settings found',
	lookup: "Couldn't look up the save folder",
	'too-broad': "That folder holds more than this game's saves",
	'too-big': 'Too large to back up (over 1 GB)',
	linked: 'The save folder contains links to other folders',
	'no-space': 'Not enough free disk space',
	changing: 'The game was still saving. Try again in a moment',
	busy: 'Another backup just started. Try again in a moment',
	unreadable: "Some save files couldn't be read",
	missing: "That folder or backup couldn't be found",
	damaged: 'This backup is missing files, so it was not used',
	unfinished: 'An earlier restore was interrupted. Look for a folder ending in ".toolkit-old" beside your saves',
	'by-hand': "These settings sit among the game's own files. Use Open backups folder and copy back what you need",
	stopped: RESTART_TEXT,
	'in-use': 'The saves are in use. Close the game and try again',
};

export const REASON_TEXT: Record<Reason, string> = {
	before: 'before playing',
	after: 'after playing',
	manual: 'manual',
	restore: 'before restore',
};

export const resultText = (code: string) => RESULT_TEXT[code] ?? 'Something went wrong';

export const autoBackup = {
	get: () => localStorage.getItem(AUTO_KEY) !== 'off',
	set: (on: boolean) => localStorage.setItem(AUTO_KEY, on ? 'on' : 'off'),
};

function parse<T>(reply: unknown): T {
	return (typeof reply === 'string' ? JSON.parse(reply) : reply) as T;
}

// One backup or restore at a time.
let queue: Promise<unknown> = Promise.resolve();
function inTurn(work: () => Promise<unknown>): Promise<string> {
	const result = queue.then(work).then(
		(reply) => {
			const { code, detail } = parse<{ code: string; detail?: string }>(reply);
			if (detail) console.error('[Game Toolkit] Backend error:', detail);
			return code;
		},
		(error) => {
			console.error('[Game Toolkit] Backend call failed:', String(error));
			return 'stopped';
		},
	);
	queue = result;
	return result;
}

export function backUp(appId: number, reason: Reason, name = appName(appId)): Promise<string> {
	return inTurn(() => backend.backup_saves(appId, name, accountId(), reason));
}

export function restore(appId: number, id: string): Promise<string> {
	return inTurn(() => backend.restore_backup(appId, appName(appId), id));
}

export function chooseFolder(appId: number, path: string): Promise<string> {
	return inTurn(() => backend.choose_save_folder(appId, path));
}

export async function listBackups(appId: number): Promise<{ folder?: string; backups: Backup[] }> {
	const reply = parse<{ folder?: string; backups?: Backup[] }>(await backend.list_backups(appId, appName(appId)));
	return { folder: reply.folder, backups: reply.backups ?? [] };
}

export async function listGames(): Promise<{ folder: string; started: boolean; games: { appid: number; name: string }[] }> {
	const reply = parse<any>(await backend.list_games());
	const games = (reply.games ?? []).map((game: any) => ({ appid: game.appid, name: game.name || appName(game.appid) }));
	return { ...reply, games: games.filter((game: any) => game.name).sort((a: any, b: any) => a.name.localeCompare(b.name)) };
}

const running = new Map<number, number>(); // instance -> game
export const isRunning = (appId: number) => [...running.values()].includes(appId);

async function automatic(appId: number, reason: 'before' | 'after') {
	let code = await backUp(appId, reason);
	if (reason === 'after' && ['changing', 'busy', 'unreadable'].includes(code)) {
		await new Promise((done) => setTimeout(done, RETRY_MS));
		if (isRunning(appId)) return;
		code = await backUp(appId, reason);
	}
	// Stay quiet unless a game with saves could not be protected.
	if (['no-space', 'too-big', 'failed', 'stopped', 'unreadable'].includes(code) || (reason === 'after' && code === 'changing')) {
		notify(`${appName(appId)}: saves not backed up`, resultText(code));
	}
}

/** Backs up saves as games start and stop. Returns a function that stops watching. */
export function watchGames(): () => void {
	return onGameRunning((appId, instance, started) => {
		if (started) running.set(instance, appId);
		else running.delete(instance);
		if (!appId || appId >= 2 ** 31 || !autoBackup.get()) return;
		if (started) automatic(appId, 'before');
		// Give the game a moment to finish writing.
		else setTimeout(() => !isRunning(appId) && automatic(appId, 'after'), SETTLE_MS);
	});
}
