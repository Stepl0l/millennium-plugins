import { onGameRunning } from './steam';

const KEY = 'game-toolkit.volume';
// Check often while a game starts, then now and then for sound that begins later, such as after a launcher.
const FAST_MS = 250;
const FAST_FOR_MS = 180_000;
const SLOW_MS = 2000;
const MAX_FAILURES = 5;
// Some games set their own level while loading. Only changes after this count as yours.
const SETTLE_MS = 15_000;

/** A percentage, or null to leave the volume alone. */
export type Level = number | null;

interface Saved {
	all: Level;
	games: Record<string, Level>;
	remember: boolean;
}

const valid = (level: unknown): Level => (typeof level === 'number' && level >= 0 && level <= 100 ? Math.round(level) : null);

function read(): Saved {
	try {
		const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		const games = Object.entries(saved?.games ?? {}).map(([id, level]) => [id, valid(level)]);
		return { all: valid(saved?.all), games: Object.fromEntries(games), remember: saved?.remember !== false };
	} catch {
		return { all: null, games: {}, remember: true };
	}
}
const write = (saved: Saved) => localStorage.setItem(KEY, JSON.stringify(saved));

export const levelForAll = (): Level => read().all;
export const setLevelForAll = (level: Level) => write({ ...read(), all: level });

/** Whether a level you change while playing becomes that game's starting volume. On unless turned off. */
export const remembers = (): boolean => read().remember;
export const setRemembers = (remember: boolean) => write({ ...read(), remember });

/** This game's own setting, or undefined if it follows the one for all games. */
export const ownLevel = (appId: number): Level | undefined => read().games[appId];
export function setOwnLevel(appId: number, level: Level | undefined): void {
	const saved = read();
	if (level === undefined) delete saved.games[appId];
	else saved.games[appId] = level;
	write(saved);
}

export function levelFor(appId: number): Level {
	const own = ownLevel(appId);
	return own === undefined ? levelForAll() : own;
}

export const describe = (level: Level) => (level === null ? 'not set' : `${level}%`);
export const describeVolume = (appId: number) => describe(levelFor(appId));

const running = new Set<number>();

/** Returns false if Windows' mixer could not be used. */
async function apply(appId: number, level: number, again: boolean): Promise<boolean> {
	try {
		const reply: any = await backend.set_game_volume(appId, level, again);
		const { code, detail } = typeof reply === 'string' ? JSON.parse(reply) : reply;
		if (code !== 'ok') console.warn('[Game Toolkit] Volume not set:', detail ?? code);
		return code === 'ok';
	} catch (error) {
		console.warn('[Game Toolkit] Volume not set:', String(error));
		return false;
	}
}

interface Seen {
	/** Each sound's level when last looked at, and when it was first seen. */
	sounds: Map<string, { percent: number; since: number }>;
}
const seen = new Map<number, Seen>();

/** Looks for a level that was changed by hand, and keeps it for next time. */
async function remember(appId: number): Promise<void> {
	// "Don't change" means leaving this game alone.
	if (!remembers() || ownLevel(appId) === null) return void seen.delete(appId);
	const before = seen.get(appId) ?? { sounds: new Map() };
	seen.set(appId, before);
	try {
		const reply: any = await backend.get_game_volume(appId);
		const { sounds = [] } = typeof reply === 'string' ? JSON.parse(reply) : reply;
		// Toolkit changed the level meanwhile, or the game closed.
		if (seen.get(appId) !== before) return;
		const now = Date.now();
		for (const { name, percent } of sounds as { name: string; percent: number }[]) {
			const known = before.sounds.get(name);
			before.sounds.set(name, { percent, since: known?.since ?? now });
			// Silence is not kept: the next start would seem to have no sound at all.
			if (known && known.percent !== percent && percent > 0 && now - known.since >= SETTLE_MS) setOwnLevel(appId, percent);
		}
	} catch (error) {
		console.warn('[Game Toolkit] Volume not read:', String(error));
	}
}

/** Uses a changed setting at once if the game is already running. */
export function applyNow(appId: number): void {
	const level = levelFor(appId);
	if (level === null || !running.has(appId)) return;
	seen.delete(appId);
	// What Toolkit sets itself is not a change made by hand.
	void apply(appId, level, true).then(() => seen.delete(appId));
}

/** Sets each game's volume as soon as it makes sound. Later changes in the game or the mixer are kept. */
export function watchVolume(): () => void {
	const timers = new Map<number, ReturnType<typeof setTimeout>>();
	const stop = (appId: number) => {
		clearTimeout(timers.get(appId));
		timers.delete(appId);
		running.delete(appId);
		seen.delete(appId);
	};
	const unregister = onGameRunning((appId, _instance, started) => {
		stop(appId);
		if (!started) return;
		running.add(appId);
		const begun = Date.now();
		let failures = 0;
		let looked = 0;
		const check = async () => {
			const level = levelFor(appId);
			if (level !== null) failures = (await apply(appId, level, false)) ? 0 : failures + 1;
			if (Date.now() - looked >= SLOW_MS && running.has(appId)) {
				looked = Date.now();
				await remember(appId);
			}
			if (!timers.has(appId) || timers.get(appId) !== mine || failures >= MAX_FAILURES) return;
			next(Date.now() - begun < FAST_FOR_MS && level !== null ? FAST_MS : SLOW_MS);
		};
		let mine: ReturnType<typeof setTimeout>;
		const next = (delay: number) => {
			mine = setTimeout(check, delay);
			timers.set(appId, mine);
		};
		next(0);
	});
	return () => {
		unregister();
		for (const appId of [...timers.keys()]) stop(appId);
	};
}
