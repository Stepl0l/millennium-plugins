// Feeds the recorder from Steam and keeps its results on disk.
import { parseHistory, PlayRecord, Recorder, TICK_MS, toLine, UNKNOWN_GAME, FIRST_SHORTCUT } from './recorder';
import { accountId, appName, onGameRunning, runningApps, steamTotals } from './steam';
import { needsRestart } from './version';

export type Status = 'loading' | 'restart' | 'unreadable' | 'signed-out' | 'ready';

const RETRY_MS = 5000;
const NAME_TRIES_MS = [0, 1000, 3000, 10000, 30000];
const LINES_AT_ONCE = 1000;

export const clock = { wall: () => Date.now(), steady: () => performance.now() };

/** Millennium may hand back JSON text or the object already made from it. */
function reply(value: unknown): any {
	const result = typeof value === 'string' ? JSON.parse(value) : value;
	return result && typeof result === 'object' ? result : { code: 'failed' };
}

export class Watcher {
	status: Status = 'loading';
	folder = '';
	damaged = 0;
	/** True while the last attempt to save did not work. */
	saveFailed = false;
	recorder?: Recorder;
	private account = '';
	/** Being written right now. */
	private saving: PlayRecord[] = [];
	private saved = new Map<string, PlayRecord>();
	private live = new Map<number, number>();
	private queue: Promise<unknown> = Promise.resolve();
	private timers = new Set<number>();
	private listeners = new Set<() => void>();
	private lastCount = -1;
	private stopped = false;
	private generation = 0;
	private unregister: () => void;

	constructor() {
		this.unregister = onGameRunning((app, instance, running) => this.onGame(app, instance, running));
		this.connect();
		const tick = window.setInterval(() => this.tick(), TICK_MS);
		this.timers.add(tick);
	}

	/** Saves what it can and stops. A game still running is finished off the next time the plugin starts. */
	stop(): void {
		this.recorder?.advance();
		this.flush();
		this.stopped = true;
		this.unregister();
		this.timers.forEach((timer) => window.clearTimeout(timer));
		this.listeners.clear();
	}

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private changed(): void {
		this.listeners.forEach((listener) => listener());
	}

	private later(work: () => void, ms: number): void {
		const timer = window.setTimeout(() => {
			this.timers.delete(timer);
			if (!this.stopped) work();
		}, ms);
		this.timers.add(timer);
	}

	private async connect(): Promise<void> {
		const generation = ++this.generation;
		const outdated = () => this.stopped || generation !== this.generation;
		const retry = (status: Status) => {
			this.status = status;
			this.changed();
			this.later(() => generation === this.generation && this.connect(), RETRY_MS);
		};
		const account = accountId();
		if (!account) return retry('signed-out');
		try {
			// Anything still being saved has to land before it is read back.
			await this.queue;
			const old = await needsRestart();
			if (outdated()) return;
			if (old) return retry('restart');
			const data = reply(await backend.load_history(account));
			if (outdated()) return;
			if (data.code !== 'ok') return retry('unreadable');
			const { records, damaged } = parseHistory(data.history ?? '');
			this.account = account;
			this.folder = data.folder;
			this.damaged = damaged;
			this.saved = new Map(records.map((r) => [r.id, r]));
			this.recorder = new Recorder(clock, data.state, data.playing, records[0]?.start);
		} catch (error) {
			console.error('[Playtime History] Could not load the history:', String(error));
			if (!outdated()) retry('unreadable');
			return;
		}
		for (const [instance, app] of this.live) this.begin(app, instance);
		for (const app of runningApps()) if (![...this.live.values()].includes(app)) this.recorder.start(app, appName(app));
		this.status = 'ready';
		this.flush();
	}

	private begin(app: number, instance: number): void {
		this.recorder?.start(app, appName(app), instance);
		if (!app) this.findName(instance);
	}

	/** Steam does not say which non-Steam game started, but soon lists it as running. */
	private findName(instance: number, attempt = 0): void {
		if (attempt >= NAME_TRIES_MS.length) return;
		this.later(() => {
			if (this.live.get(instance) !== 0) return;
			const known = [...this.live.values()];
			const app = runningApps().find((id) => id >= FIRST_SHORTCUT && !known.includes(id));
			if (!app) return this.findName(instance, attempt + 1);
			this.live.set(instance, app);
			this.recorder?.identify(instance, app, appName(app) || UNKNOWN_GAME);
			this.flush();
		}, NAME_TRIES_MS[attempt]);
	}

	private onGame(app: number, instance: number, running: boolean): void {
		if (running) {
			this.live.set(instance, app);
			this.begin(app, instance);
		} else {
			const known = this.live.get(instance);
			this.live.delete(instance);
			this.recorder?.stop(app || known || 0, instance);
		}
		if (this.recorder) this.flush();
	}

	private tick(): void {
		const account = accountId();
		if (this.account && account && account !== this.account) {
			// Someone else signed in: their play belongs in their own folder.
			this.recorder?.advance();
			this.flush();
			this.recorder = undefined;
			this.account = '';
			this.status = 'loading';
			this.lastCount = -1;
			this.connect();
			return;
		}
		if (!this.recorder) return;
		this.recorder.advance();
		if (this.recorder.needsCheck()) this.check();
		else this.flush();
	}

	/** Compares Steam's totals, once the library has stopped growing after Steam starts. */
	check(): void {
		if (!this.recorder) return;
		const list = steamTotals();
		const settled = list.length === this.lastCount;
		this.lastCount = list.length;
		if (settled) this.recorder.check(list);
		this.flush();
	}

	records(): PlayRecord[] {
		if (!this.recorder) return [];
		const all = new Map(this.saved);
		for (const r of [...this.saving, ...this.recorder.pending, ...this.recorder.current()]) all.set(r.id, r);
		return [...all.values()].sort((a, b) => a.start - b.start);
	}

	private flush(): Promise<void> {
		const { recorder, account } = this;
		if (!recorder || !account) return Promise.resolve();
		const work = this.queue.then(() => this.save(recorder, account)).catch((error) => {
			console.error('[Playtime History] Could not save:', String(error));
			this.saveFailed = true;
		});
		this.queue = work;
		return work.then(() => this.changed());
	}

	/**
	 * History first, then the state that depends on it. If Steam closes in between, the same lines are
	 * written again next time with the same ids, and count once.
	 */
	private async save(recorder: Recorder, account: string): Promise<void> {
		const batch = recorder.pending;
		const state = recorder.dirty ? recorder.stateText() : undefined;
		const playing = recorder.playing ? recorder.playingText() : undefined;
		recorder.pending = [];
		recorder.dirty = false;
		const waiting = [...batch];
		this.saving = waiting;
		try {
			while (waiting.length) {
				const year = new Date(waiting[0].start).getFullYear();
				const part = waiting.filter((r) => new Date(r.start).getFullYear() === year).slice(0, LINES_AT_ONCE);
				const { code } = reply(await backend.append_history(account, year, part.map(toLine).join('\n')));
				if (code !== 'ok') throw new Error(`history: ${code}`);
				for (const r of part) {
					if (recorder === this.recorder) this.saved.set(r.id, r);
					waiting.splice(waiting.indexOf(r), 1);
				}
			}
			if (state) {
				const { code } = reply(await backend.save_state(account, state));
				if (code !== 'ok') throw new Error(`state: ${code}`);
			}
			if (playing) {
				const { code } = reply(await backend.save_playing(account, playing));
				if (code !== 'ok') throw new Error(`session: ${code}`);
			}
			this.saveFailed = false;
		} catch (error) {
			// Try again on the next tick.
			recorder.pending = [...waiting, ...recorder.pending];
			recorder.dirty = true;
			throw error;
		} finally {
			this.saving = [];
		}
	}

	/** Moves the history to the Recycle Bin and starts again from now. Returns 'ok' or why not. */
	deleteHistory(): Promise<string> {
		const work = this.queue.then(async () => {
			if (!this.recorder) return 'failed';
			const { code } = reply(await backend.delete_history(this.account));
			if (code !== 'ok') return String(code);
			this.recorder.reset();
			this.saved.clear();
			this.damaged = 0;
			return 'ok';
		});
		this.queue = work.catch(() => undefined);
		return work.then((code) => {
			this.check();
			return code;
		});
	}

	async exportCsv(text: string): Promise<{ code: string; name?: string }> {
		return reply(await backend.export_csv(text));
	}
}
