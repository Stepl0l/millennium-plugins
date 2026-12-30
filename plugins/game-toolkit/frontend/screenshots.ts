import { notify } from './message';
import { accountId, nameOfGameId, onScreenshot } from './steam';

const AUTO_KEY = 'game-toolkit.copy-screenshots';
const SETTLE_MS = 1500;
const RETRY_MS = 5000;

export const autoCopy = {
	get: () => localStorage.getItem(AUTO_KEY) !== 'off',
	set: (on: boolean) => localStorage.setItem(AUTO_KEY, on ? 'on' : 'off'),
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

/** Copies each new screenshot shortly after it is taken. Returns a function that stops. */
export function watchScreenshots(): () => void {
	const waiting = new Map<string, number>();
	const stop = onScreenshot((gameId) => {
		if (!autoCopy.get()) return;
		// Several quick screenshots are copied together.
		clearTimeout(waiting.get(gameId));
		const run = async (retry: boolean) => {
			waiting.delete(gameId);
			const { code } = await copyGame(gameId, true);
			if (code === 'ok') return;
			if (retry && code === 'failed') waiting.set(gameId, window.setTimeout(() => run(false), RETRY_MS));
			else notify('Screenshot not copied', code === 'no-space' ? 'Not enough free disk space' : 'It is still saved in Steam');
		};
		waiting.set(gameId, window.setTimeout(() => run(true), SETTLE_MS));
	});
	return () => {
		stop();
		waiting.forEach((timer) => clearTimeout(timer));
	};
}
