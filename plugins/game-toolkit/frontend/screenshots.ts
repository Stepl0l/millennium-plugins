import { notify } from './message';
import { accountId, deleteScreenshot, nameOfGameId, onScreenshot, screenshotPath } from './steam';

const AUTO_KEY = 'game-toolkit.copy-screenshots';
const KEEP_KEY = 'game-toolkit.keep-steam-screenshots';
const SETTLE_MS = 1500;
const RETRY_MS = 5000;

export const autoCopy = {
	get: () => localStorage.getItem(AUTO_KEY) !== 'off',
	set: (on: boolean) => localStorage.setItem(AUTO_KEY, on ? 'on' : 'off'),
};

/** Whether Steam also keeps its own file of each new screenshot. */
export const keepInSteam = {
	get: () => localStorage.getItem(KEEP_KEY) === 'on',
	set: (on: boolean) => localStorage.setItem(KEEP_KEY, on ? 'on' : 'off'),
};

export interface CopyResult {
	code: string;
	copied: number;
}

const parse = (reply: any) => (typeof reply === 'string' ? JSON.parse(reply) : reply);

export async function copyGame(gameId: string, onlyRecent: boolean): Promise<CopyResult> {
	try {
		return parse(await backend.copy_screenshots(accountId(), gameId, nameOfGameId(gameId), onlyRecent));
	} catch (error) {
		console.error('[Game Toolkit] Screenshot copy failed:', error);
		return { code: 'failed', copied: 0 };
	}
}

export async function listScreenshotGames(): Promise<{ folder: string; started: boolean; games: string[] }> {
	const reply = parse(await backend.list_screenshot_games(accountId()));
	return { ...reply, games: reply.games ?? [] };
}

/** Deletes new screenshots from Steam, but only those with an identical copy in Pictures. */
async function removeFromSteam(gameId: string, handles: Set<number>): Promise<void> {
	for (const handle of handles) {
		try {
			const file = (await screenshotPath(gameId, handle)).split(/[\\/]/).pop() ?? '';
			const safe = await backend.screenshot_is_copied(accountId(), gameId, nameOfGameId(gameId), file);
			if (safe !== true || !(await deleteScreenshot(gameId, handle))) console.warn('[Game Toolkit] Kept in Steam too:', file);
		} catch (error) {
			console.error('[Game Toolkit] Kept in Steam too:', error);
		}
	}
}

/** Copies each new screenshot shortly after it is taken. Returns a function that stops. */
export function watchScreenshots(): () => void {
	const waiting = new Map<string, { timer: number; handles: Set<number> }>();
	const stop = onScreenshot((gameId, handle) => {
		if (!autoCopy.get()) return;
		// Several quick screenshots are copied together.
		const handles = waiting.get(gameId)?.handles ?? new Set<number>();
		if (typeof handle === 'number') handles.add(handle);
		clearTimeout(waiting.get(gameId)?.timer);
		const plan = (retry: boolean, delay: number) => waiting.set(gameId, { handles, timer: window.setTimeout(() => run(retry), delay) });
		const run = async (retry: boolean) => {
			waiting.delete(gameId);
			const { code } = await copyGame(gameId, true);
			if (code === 'ok') {
				if (!keepInSteam.get()) await removeFromSteam(gameId, handles);
				return;
			}
			if (retry && code === 'failed') {
				// One taken in the meantime copies these too.
				const next = waiting.get(gameId);
				if (next) handles.forEach((id) => next.handles.add(id));
				else plan(false, RETRY_MS);
			} else notify('Screenshot not copied', code === 'no-space' ? 'Not enough free disk space' : 'It is still saved in Steam');
		};
		plan(true, SETTLE_MS);
	});
	return () => {
		stop();
		waiting.forEach(({ timer }) => clearTimeout(timer));
	};
}
