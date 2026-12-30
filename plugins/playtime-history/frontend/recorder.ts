// Decides what counts as playtime. It has no timers and touches no files, so it can be tested with a fake clock.
import { dayStart, isoLocal } from './time';

/** One stretch of play. "unseen" is time Steam added to a game's total that this plugin did not see happen. */
export interface PlayRecord {
	id: string;
	app: number;
	game: string;
	kind: 'played' | 'unseen';
	start: number;
	end: number;
	seconds: number;
}

export interface SteamTotal {
	app: number;
	name: string;
	minutes: number;
	/** Minutes in the last two weeks. */
	recent: number;
	/** Seconds since 1970, or 0 if never played. */
	lastPlayed: number;
}

export interface Clock {
	/** The computer's clock, in milliseconds. It can be changed at any time. */
	wall(): number;
	/** Milliseconds that only ever move forward. */
	steady(): number;
}

interface Open {
	id: string;
	app: number;
	game: string;
	start: number;
	end: number;
	ms: number;
	instances: Set<number>;
}

/** Play already counted that Steam's total may not include yet, and time asleep that Steam may have counted. */
interface Credit {
	live: number;
	ignore: number;
}

export const TICK_MS = 60_000;
/** Longer than this between ticks means the computer slept. Steam may delay a tick to about two minutes. */
const GAP_MS = 180_000;
const CLOCK_CHANGE_MS = 5000;
const TOLERANCE = 180;
const DAY = 86_400;
const CHECK_EVERY_MS = 6 * 3_600_000;
/** Marks a game that was already running when the plugin started. */
const ADOPTED = -1;
/** Larger ids are non-Steam shortcuts, which Steam keeps no total for. */
export const FIRST_SHORTCUT = 2 ** 31;
export const UNKNOWN_GAME = 'Non-Steam game';

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export function toLine(r: PlayRecord): string {
	return JSON.stringify({ id: r.id, app: r.app, game: r.game, kind: r.kind, start: isoLocal(r.start), end: isoLocal(r.end), seconds: r.seconds });
}

/** Reads history text. Damaged lines are skipped and counted; repeats keep the longest version. */
export function parseHistory(text: string): { records: PlayRecord[]; damaged: number } {
	const found = new Map<string, PlayRecord>();
	let damaged = 0;
	for (const line of text.split('\n')) {
		if (!line.trim()) continue;
		try {
			const raw = JSON.parse(line);
			const start = Date.parse(raw.start);
			const end = Math.max(start, Date.parse(raw.end));
			const ok = typeof raw.id === 'string' && finite(raw.app) && finite(start) && finite(end) && finite(raw.seconds) && raw.seconds > 0;
			if (!ok || !['played', 'unseen'].includes(raw.kind)) throw new Error('not a record');
			const before = found.get(raw.id);
			if (!before || before.seconds < raw.seconds)
				found.set(raw.id, { id: raw.id, app: raw.app, game: String(raw.game || `Game ${raw.app}`), kind: raw.kind, start, end, seconds: raw.seconds });
		} catch {
			damaged++;
		}
	}
	return { records: [...found.values()].sort((a, b) => a.start - b.start), damaged };
}

function parseObject(text: string | undefined): any {
	try {
		const value = JSON.parse(text ?? '');
		return value && typeof value === 'object' ? value : undefined;
	} catch {
		return undefined;
	}
}

export class Recorder {
	since: number;
	/** Finished stretches waiting to be written. */
	pending: PlayRecord[] = [];
	/** True when the saved state no longer matches. */
	dirty = true;
	private open: Open[] = [];
	/** When Steam's totals were last compared, or 0 before the first time. */
	private checked = 0;
	private totals = new Map<number, number>();
	private credits = new Map<number, Credit>();
	private lastWall: number;
	private lastSteady: number;

	constructor(
		private clock: Clock,
		stateText?: string,
		playingText?: string,
		oldest?: number,
	) {
		this.lastWall = clock.wall();
		this.lastSteady = clock.steady();
		const state = parseObject(stateText);
		this.since = finite(state?.since) ? state.since : Math.min(oldest ?? Infinity, this.lastWall);
		if (!state) return;
		if (finite(state.checked)) this.checked = state.checked;
		for (const [app, minutes] of Object.entries(state.totals ?? {})) if (finite(minutes)) this.totals.set(Number(app), minutes);
		for (const [app, pair] of Object.entries<any>(state.credits ?? {}))
			if (finite(pair?.[0]) && finite(pair?.[1])) this.credits.set(Number(app), { live: pair[0], ignore: pair[1] });
		this.recover(Array.isArray(state.open) ? state.open : [], parseObject(playingText)?.playing);
	}

	/** Finishes sessions cut off by a crash or by Steam closing, at the last minute they were seen. */
	private recover(open: any[], beats: unknown): void {
		for (const o of open) {
			if (typeof o?.id !== 'string' || !finite(o.app) || !finite(o.start) || !finite(o.end) || !finite(o.ms)) continue;
			const beat = Array.isArray(beats) ? beats.find((b) => b?.id === o.id) : undefined;
			const newer = finite(beat?.end) && finite(beat?.ms) && beat.ms > o.ms ? beat : o;
			this.close({ ...o, end: newer.end, ms: newer.ms, game: String(o.game), instances: new Set() });
		}
	}

	private credit(app: number): Credit {
		const credit = this.credits.get(app) ?? { live: 0, ignore: 0 };
		this.credits.set(app, credit);
		return credit;
	}

	private tracked(app: number): boolean {
		return app > 0 && app < FIRST_SHORTCUT;
	}

	private begin(app: number, game: string, instances: Set<number>): void {
		const now = this.lastWall;
		this.open.push({ id: `${now}-${app || `x${[...instances][0]}`}`, app, game, start: now, end: now, ms: 0, instances });
		this.dirty = true;
	}

	private close(o: Open): void {
		const seconds = Math.round(o.ms / 1000);
		this.dirty = true;
		if (seconds < 1) return;
		this.pending.push({ id: o.id, app: o.app, game: o.game, kind: 'played', start: o.start, end: o.end, seconds });
		if (this.tracked(o.app)) this.credit(o.app).live += seconds;
	}

	/** Finishes every open stretch and carries on in a new one from now. */
	private split(ignoreSeconds: number): void {
		const before = this.open;
		this.open = [];
		for (const o of before) {
			this.close(o);
			if (this.tracked(o.app)) this.credit(o.app).ignore += Math.min(DAY, Math.max(0, ignoreSeconds));
			this.begin(o.app, o.game, o.instances);
		}
	}

	/** Adds the time since the last call. Call it every minute and around every event. */
	advance(): void {
		const wall = this.clock.wall();
		const steady = this.clock.steady();
		const passed = Math.max(0, steady - this.lastSteady);
		const drift = wall - this.lastWall - passed;
		const lastWall = this.lastWall;
		this.lastWall = wall;
		this.lastSteady = steady;
		if (!this.open.length) return;
		if (passed > GAP_MS) return this.split(passed / 1000); // Asleep, so the gap is not play.
		const changed = Math.abs(drift) > CLOCK_CHANGE_MS;
		for (const o of this.open) {
			o.ms += passed;
			o.end = changed ? lastWall + passed : wall;
		}
		// The clock was changed, or the computer slept and the steady clock stopped too.
		if (changed) this.split(drift / 1000);
	}

	start(app: number, game: string, instance = ADOPTED): void {
		this.advance();
		const running = app ? this.open.find((o) => o.app === app) : undefined;
		if (running) running.instances.add(instance);
		else this.begin(app, game, new Set([instance]));
	}

	stop(app: number, instance: number): void {
		this.advance();
		const o = this.open.find((x) => x.instances.has(instance) && instance !== ADOPTED) ?? (app ? this.open.find((x) => x.app === app) : undefined);
		if (!o) return;
		if (!o.instances.delete(instance)) o.instances.delete(ADOPTED);
		if (o.instances.size) return;
		this.open.splice(this.open.indexOf(o), 1);
		this.close(o);
	}

	/** Names a non-Steam game that Steam started without saying which one it was. */
	identify(instance: number, app: number, game: string): void {
		const o = this.open.find((x) => x.app === 0 && x.instances.has(instance));
		if (!o) return;
		const same = this.open.find((x) => x.app === app);
		if (same) {
			same.instances.add(instance);
			this.open.splice(this.open.indexOf(o), 1);
		} else Object.assign(o, { app, game });
		this.dirty = true;
	}

	isOpen(app: number): boolean {
		return this.open.some((o) => o.app === app);
	}

	get playing(): boolean {
		return this.open.length > 0;
	}

	/** Sessions still running, as records for the page. */
	current(): PlayRecord[] {
		this.advance();
		return this.open
			.filter((o) => o.ms >= 1000)
			.map((o) => ({ id: o.id, app: o.app, game: o.game, kind: 'played', start: o.start, end: o.end, seconds: Math.round(o.ms / 1000) }));
	}

	/** True once a day, and every few hours. */
	needsCheck(): boolean {
		const now = this.clock.wall();
		return !this.checked || dayStart(now) !== dayStart(this.checked) || Math.abs(now - this.checked) >= CHECK_EVERY_MS;
	}

	/** True if this list looks complete. While Steam starts, it can be short. */
	private believable(list: SteamTotal[]): boolean {
		return list.length > 0 && list.length >= this.totals.size / 2;
	}

	/**
	 * Compares Steam's totals with the last ones seen. Whatever grew by more than was recorded live happened
	 * elsewhere or while the plugin was off. Steam can update a total late, so live play is held as credit until
	 * the total catches up.
	 */
	check(list: SteamTotal[]): boolean {
		this.advance();
		if (!this.believable(list)) return false;
		const now = this.lastWall;
		const first = !this.checked;
		for (const item of list) {
			if (!this.tracked(item.app) || !finite(item.minutes)) continue;
			const known = this.totals.get(item.app);
			if (first) {
				this.totals.set(item.app, item.minutes);
				// Steam will add the whole session to the total, including the part from before recording began.
				const credit = this.credits.get(item.app);
				if (this.isOpen(item.app)) this.credit(item.app).ignore = DAY;
				else if (credit) this.credits.set(item.app, { live: 0, ignore: credit.live + credit.ignore });
				continue;
			}
			if (this.isOpen(item.app)) continue;
			const played = item.lastPlayed * 1000;
			// A game not seen before may arrive with old hours, so only its recent ones can count.
			const added = known === undefined ? (played > this.checked ? Math.min(item.minutes, item.recent) : 0) : item.minutes - known;
			this.totals.set(item.app, item.minutes);
			if (added <= 0) continue;
			const { live, ignore } = this.credits.get(item.app) ?? { live: 0, ignore: 0 };
			const tolerance = TOLERANCE + live * 0.02;
			let unseen = added * 60 - live;
			const waiting = -unseen > tolerance ? -unseen : 0;
			if (waiting) this.credits.set(item.app, { live: waiting, ignore });
			else this.credits.delete(item.app);
			if (live && unseen <= tolerance) continue; // Rounding, not play somewhere else.
			unseen -= ignore;
			// Late news of play from before recording began.
			if (unseen < 60 || (played && played < this.since)) continue;
			const seconds = Math.round(unseen);
			const latest = played && played < now ? played : now;
			const end = Math.min(now, Math.max(latest, Math.min(this.checked, latest) + seconds * 1000));
			this.pending.push({
				id: `u${this.checked}-${item.app}`,
				app: item.app,
				game: item.name,
				kind: 'unseen',
				start: Math.min(this.checked, end - seconds * 1000),
				end,
				seconds,
			});
		}
		this.checked = now;
		this.dirty = true;
		return true;
	}

	/** Forgets everything and starts again from now. Games being played carry on from zero. */
	reset(): void {
		this.advance();
		const carried = new Map<number, Credit>();
		for (const [app, credit] of this.credits) carried.set(app, { live: 0, ignore: credit.live + credit.ignore });
		for (const o of this.open) if (this.tracked(o.app)) carried.set(o.app, { live: 0, ignore: (carried.get(o.app)?.ignore ?? 0) + o.ms / 1000 });
		const before = this.open;
		this.open = [];
		this.pending = [];
		this.totals.clear();
		this.credits = carried;
		this.checked = 0;
		this.since = this.lastWall;
		for (const o of before) this.begin(o.app, o.game, o.instances);
		this.dirty = true;
	}

	stateText(): string {
		return JSON.stringify({
			note: "Used by the Playtime History plugin to compare Steam's totals. Your history is in the .jsonl files.",
			since: this.since,
			checked: this.checked,
			open: this.open.map(({ instances: _, ...o }) => o),
			credits: Object.fromEntries([...this.credits].map(([app, c]) => [app, [c.live, c.ignore]])),
			totals: Object.fromEntries(this.totals),
		});
	}

	playingText(): string {
		return JSON.stringify({ playing: this.open.map(({ id, game, end, ms }) => ({ id, game, end, ms })) });
	}
}
