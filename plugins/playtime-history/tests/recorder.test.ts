import { expect, test } from 'bun:test';
import { parseHistory, PlayRecord, Recorder, SteamTotal, toLine } from '../frontend/recorder';
import { buckets, gameTotals, recordedDays, secondsWithin, Slots, toCsv, axisTicks, duration } from '../frontend/stats';

process.env.TZ = 'Europe/Copenhagen';
const MIN = 60_000, H = 60 * MIN, A = 100, B = 200, SHORTCUT = 3_000_000_000;
const at = (text: string) => new Date(text).getTime();

/** A pretend PC: disk, clock and Steam totals. `load` is what happens when the plugin starts again. */
class Pc {
	wall: number; steady = 1000; history = ''; state?: string; playing?: string; r: Recorder;
	constructor(start: string) { this.wall = at(start); this.r = this.load(); }
	clock = { wall: () => this.wall, steady: () => this.steady };
	load() {
		const { records } = parseHistory(this.history);
		return (this.r = new Recorder(this.clock, this.state, this.playing, records[0]?.start));
	}
	save(stopAfter = 3) { // stopAfter 1 = crash once the history is written, 2 = once the state is
		for (const r of this.r.pending) this.history += toLine(r) + '\n';
		if (stopAfter < 2) return;
		this.r.pending = []; if (this.r.dirty) this.state = this.r.stateText(); this.r.dirty = false;
		if (stopAfter < 3) return;
		this.playing = this.r.playingText();
	}
	skip(ms: number, steady = ms) { this.wall += ms; this.steady += steady; }
	run(minutes: number) { for (let i = 0; i < minutes; i++) { this.skip(MIN); this.r.advance(); this.save(); } }
	totals(a: number, more: Partial<SteamTotal> = {}, b = 0) {
		const ok = this.r.check([{ app: A, name: 'Alpha', minutes: a, recent: 0, lastPlayed: this.wall / 1000, ...more }, { app: B, name: 'Beta', minutes: b, recent: 0, lastPlayed: this.wall / 1000 }]);
		this.save();
		return ok;
	}
	get records(): PlayRecord[] { return parseHistory(this.history).records; }
	sum(kind: string, app = A) { return this.records.filter((r) => r.kind === kind && r.app === app).reduce((s, r) => s + r.seconds, 0) / 60; }
}

test('a plain session', () => {
	const pc = new Pc('2026-12-01T18:00:00');
	pc.r.start(A, 'Alpha', 1); pc.run(42); pc.skip(30_000); pc.r.stop(A, 1); pc.save();
	expect(pc.records).toHaveLength(1);
	expect(pc.records[0]).toMatchObject({ app: A, game: 'Alpha', kind: 'played', seconds: 42.5 * 60, start: at('2026-12-01T18:00:00'), end: at('2026-12-01T18:42:30') });
	expect(pc.history).toContain('"start":"2026-12-01T18:00:00+01:00"');
});

test('two games at once, and one game with two processes', () => {
	const pc = new Pc('2026-12-01T18:00:00');
	pc.r.start(A, 'Alpha', 1); pc.run(10); pc.r.start(B, 'Beta', 2); pc.r.start(A, 'Alpha', 3); pc.run(10);
	pc.r.stop(A, 1); pc.run(10); pc.r.stop(A, 3); pc.run(10); pc.r.stop(B, 2); pc.save();
	expect([pc.sum('played', A), pc.sum('played', B)]).toEqual([30, 30]);
	pc.r.stop(B, 2); pc.r.stop(999, 9); pc.save();
	expect(pc.records).toHaveLength(2);
});

test('a crash loses under a minute, and never counts twice wherever it happens', () => {
	for (const point of [0, 1, 2, 3]) {
		const pc = new Pc('2026-12-01T18:00:00');
		pc.totals(500); pc.r.start(A, 'Alpha', 1); pc.save(); pc.run(30); pc.skip(40_000);
		if (point) { pc.r.stop(A, 1); pc.save(point); } // crashes part-way through saving the end
		pc.skip(2 * H); pc.load(); pc.save(point || 3); pc.load(); pc.save(); pc.load(); pc.save();
		expect(pc.records).toHaveLength(1);
		expect(pc.sum('played')).toBeCloseTo(point ? 30 + 40 / 60 : 30, 1);
		pc.skip(MIN); pc.totals(531);
		expect(pc.sum('unseen')).toBe(0);
	}
});

test('a lost heartbeat file falls back to the state', () => {
	const pc = new Pc('2026-12-01T18:00:00');
	pc.r.start(A, 'Alpha', 1); pc.save(); pc.run(5); pc.r.start(B, 'Beta', 2); pc.save(); pc.run(5);
	pc.playing = '{"playing":[{"id'; pc.load(); pc.save();
	expect(pc.sum('played', A)).toBe(5);
});

test('sleep is not play, even if Steam counts it', () => {
	for (const steady of [8 * H, 0]) { // the steady clock may or may not run during sleep
		const pc = new Pc('2026-12-01T22:00:00');
		pc.totals(500); pc.r.start(A, 'Alpha', 1); pc.run(20); pc.skip(8 * H, steady); pc.r.advance(); pc.save(); pc.run(10); pc.r.stop(A, 1); pc.save();
		expect(pc.sum('played')).toBe(30);
		expect(pc.records).toHaveLength(2);
		pc.totals(500 + 510);
		expect(pc.sum('unseen')).toBe(0);
		pc.skip(DAY); pc.totals(1010 + 60); // the allowance is used up, so later play elsewhere counts
		expect(pc.sum('unseen')).toBe(60);
	}
});
const DAY = 24 * H;

test('changing the clock forwards or back does not change the time played', () => {
	for (const jump of [3 * H, -3 * H, 400 * DAY, -20_000]) {
		const pc = new Pc('2026-12-10T18:00:00');
		pc.r.start(A, 'Alpha', 1); pc.run(10); pc.skip(MIN + jump, MIN); pc.r.advance(); pc.save(); pc.run(9); pc.r.stop(A, 1); pc.save();
		expect(pc.sum('played')).toBeCloseTo(20, 5);
	}
});

test('a tick delayed to two minutes by Steam is still play', () => {
	const pc = new Pc('2026-12-10T18:00:00');
	pc.r.start(A, 'Alpha', 1);
	for (let i = 0; i < 10; i++) { pc.skip(2 * MIN); pc.r.advance(); }
	pc.r.stop(A, 1); pc.save();
	expect(pc.sum('played')).toBe(20);
	expect(pc.records).toHaveLength(1);
});

test('midnight, and both daylight saving changes', () => {
	const pc = new Pc('2026-12-01T23:15:00');
	pc.r.start(A, 'Alpha', 1); pc.run(120); pc.r.stop(A, 1); pc.save();
	const two = buckets(pc.records, at('2026-12-01T00:00:00'), at('2026-12-03T00:00:00'), 'day');
	expect(two.map((b) => Math.round(b.total / 60))).toEqual([45, 75]);
	for (const [day, hours] of [['2026-03-29', 23], ['2026-10-25', 25]] as const) {
		const dst = new Pc(day + 'T00:00:00');
		dst.r.start(A, 'Alpha', 1); dst.run(26 * 60); dst.r.stop(A, 1); dst.save();
		const days = buckets(dst.records, at(day + 'T00:00:00'), at(day + 'T00:00:00') + 3 * DAY, 'day');
		expect(dst.records).toHaveLength(1);
		expect(days.slice(0, 2).map((b) => Math.round(b.total / 3600))).toEqual([hours, 26 - hours]);
	}
});

test('the first look at Steam totals adds nothing', () => {
	const pc = new Pc('2026-12-01T18:00:00');
	expect(pc.r.needsCheck()).toBe(true);
	pc.totals(12345);
	expect(pc.records).toHaveLength(0);
	expect(pc.r.needsCheck()).toBe(false);
	pc.skip(6 * H); expect(pc.r.needsCheck()).toBe(true);
	const late = new Pc('2026-12-01T23:59:00');
	late.totals(1); late.skip(2 * MIN); expect(late.r.needsCheck()).toBe(true);
});

test('live play is not counted again, even when Steam updates its total late or in parts', () => {
	const pc = new Pc('2026-12-01T18:00:00');
	pc.totals(500); pc.r.start(A, 'Alpha', 1); pc.run(60);
	pc.totals(530); // still playing: left alone
	pc.r.stop(A, 1); pc.save();
	pc.totals(500); pc.skip(DAY); pc.load(); pc.totals(530); pc.skip(DAY); pc.load(); pc.totals(559); pc.skip(DAY); pc.totals(560);
	expect(pc.sum('unseen')).toBeLessThanOrEqual(1);
	expect(pc.sum('played')).toBe(60);
});

test('play elsewhere is counted once, less what was live', () => {
	const pc = new Pc('2026-12-01T12:00:00');
	pc.totals(500); pc.r.start(A, 'Alpha', 1); pc.run(60); pc.r.stop(A, 1); pc.save();
	pc.skip(5 * H); pc.totals(500 + 60 + 90); pc.totals(650); pc.load(); pc.totals(650);
	expect([pc.sum('played'), pc.sum('unseen')]).toEqual([60, 90]);
	pc.skip(DAY); pc.totals(660);
	expect(pc.sum('unseen')).toBe(100);
	const whole = buckets(pc.records, at('2026-12-01T00:00:00'), at('2026-12-04T00:00:00'), 'day');
	expect(Math.round(whole.reduce((s, b) => s + b.total, 0) / 60)).toBe(160);
	expect(whole.every((b) => b.total <= 86400)).toBe(true);
});

test('a crash while saving time not seen live does not count it twice', () => {
	const pc = new Pc('2026-12-01T12:00:00');
	pc.totals(500); pc.skip(DAY);
	const list = [{ app: A, name: 'Alpha', minutes: 560, recent: 60, lastPlayed: pc.wall / 1000 }];
	pc.r.check(list); pc.save(1); // history written, state not
	pc.skip(H); pc.load(); pc.r.check([{ ...list[0], minutes: 580 }]); pc.save();
	expect(pc.sum('unseen')).toBe(80);
});

test('time while the plugin was off lands between the checks, ending when last played', () => {
	const pc = new Pc('2026-12-01T12:00:00');
	pc.totals(500); pc.skip(10 * DAY); pc.load();
	pc.totals(500 + 600, { lastPlayed: at('2026-12-06T12:00:00') / 1000 });
	expect(pc.records[0]).toMatchObject({ kind: 'unseen', seconds: 36000, start: at('2026-12-01T12:00:00'), end: at('2026-12-06T12:00:00') });
});

test('new games, lower totals and old play arriving late', () => {
	const pc = new Pc('2026-12-10T12:00:00');
	const one = (minutes: number, recent: number, last: string, app = 7) => { pc.r.check([{ app: A, name: 'Alpha', minutes: 1, recent: 0, lastPlayed: 0 }, { app, name: 'New', minutes, recent, lastPlayed: at(last) / 1000 }]); pc.save(); };
	pc.totals(1); pc.skip(DAY);
	one(900, 0, '2026-01-01T12:00:00'); expect(pc.sum('unseen', 7)).toBe(0); // old hours, e.g. a shared library
	pc.skip(DAY); one(40, 0, '2026-01-01T12:00:00'); expect(pc.sum('unseen', 7)).toBe(0); // total went down
	pc.skip(DAY); one(100, 60, '2026-12-05T12:00:00'); expect(pc.sum('unseen', 7)).toBe(0); // played before recording began
	pc.skip(DAY); one(30, 30, '2026-12-14T08:00:00', 8); expect(pc.sum('unseen', 8)).toBe(30); // bought and played today
});

test('a half-loaded library is ignored', () => {
	const pc = new Pc('2026-12-01T12:00:00');
	const many = Array.from({ length: 100 }, (_, i) => ({ app: i + 1, name: 'G', minutes: 10, recent: 0, lastPlayed: 0 }));
	expect(pc.r.check([])).toBe(false);
	pc.r.check(many);
	expect(pc.r.check(many.slice(0, 5))).toBe(false);
});

test('installing the plugin mid-game does not count the earlier part', () => {
	const pc = new Pc('2026-12-01T12:00:00');
	pc.r.start(A, 'Alpha'); pc.run(2); pc.totals(500); pc.run(30); pc.r.stop(A, 77); pc.save();
	pc.totals(500 + 240);
	expect([pc.sum('played'), pc.sum('unseen')]).toEqual([32, 0]);
});

test('deleting starts again from now, mid-game too', () => {
	const pc = new Pc('2026-12-01T12:00:00');
	pc.totals(500); pc.r.start(A, 'Alpha', 1); pc.run(60);
	pc.history = ''; pc.r.reset(); pc.save(); pc.totals(500); pc.run(10); pc.r.stop(A, 1); pc.save(); pc.totals(570);
	expect([pc.sum('played'), pc.sum('unseen')]).toEqual([10, 0]);
	expect(pc.r.since).toBe(at('2026-12-01T13:00:00'));
});

test('non-Steam games: named late, or never', () => {
	const pc = new Pc('2026-12-01T12:00:00');
	pc.r.start(0, 'Non-Steam game', 5); pc.run(1); pc.r.identify(5, SHORTCUT, 'Emulator'); pc.run(9);
	pc.r.start(0, 'Non-Steam game', 6); pc.run(5); pc.r.stop(0, 5); pc.run(5); pc.r.stop(0, 6); pc.save();
	expect([pc.sum('played', SHORTCUT), pc.sum('played', 0)]).toEqual([15, 10]);
	expect(pc.records[0].game).toBe('Emulator');
	expect(pc.state).not.toContain(String(SHORTCUT));
});

test('damaged and repeated lines', () => {
	const good: PlayRecord = { id: 'a', app: 1, game: 'Ünï "x"', kind: 'played', start: at('2026-12-01T12:00:00'), end: at('2026-12-01T13:00:00'), seconds: 3600 };
	const text = [toLine(good), toLine({ ...good, seconds: 60 }), toLine(good).slice(0, 50), '\0\0\0', 'null', '{"id":"b","app":1,"kind":"played","start":"x","end":"y","seconds":5}', ''].join('\r\n');
	const { records, damaged } = parseHistory(text);
	expect(records).toEqual([good]);
	expect(damaged).toBe(4);
	for (const state of ['', '[]', '{"totals":5,"open":[null,{}],"credits":{"1":null}}', '{'])
		expect(() => new Recorder({ wall: () => 1e12, steady: () => 0 }, state, state).advance()).not.toThrow();
});

test('totals, colours, weeks, months and the spreadsheet', () => {
	const rec = (app: number, start: string, hours: number, game = 'G' + app): PlayRecord => ({ id: `${app}${start}`, app, game, kind: 'played', start: at(start), end: at(start) + hours * H, seconds: hours * 3600 });
	const list = [rec(1, '2026-01-31T23:00:00', 2), rec(2, '2026-02-10T12:00:00', 5), rec(1, '2026-02-16T12:00:00', 1)];
	const from = at('2026-01-15T00:00:00'), to = at('2026-03-01T00:00:00');
	expect(buckets(list, from, to, 'month').map((b) => b.total / 3600)).toEqual([1, 7]);
	expect(buckets(list, from, to, 'week').map((b) => b.total / 3600)).toEqual([0, 0, 2, 0, 5, 1, 0]);
	expect(gameTotals(list, from, to).map((g) => [g.app, g.seconds / 3600])).toEqual([[2, 5], [1, 3]]);
	expect(secondsWithin({ ...list[0], end: list[0].start }, from, to)).toBe(7200);
	expect(recordedDays(from, to, at('2026-02-27T15:00:00'), at('2026-02-28T15:00:00'))).toBe(2);
	const slots = new Slots(3);
	slots.assign([1, 2, 3]);
	expect([...slots.assign([3, 9, 1])]).toEqual([[3, 2], [9, 1], [1, 0]]);
	expect(axisTicks(0).length).toBeGreaterThan(1);
	for (const most of [59, 3600, 7300, 90000, 5e6, 5e9]) { const t = axisTicks(most); expect(t.at(-1)! >= most && t.length <= 6).toBe(true); }
	expect([duration(0), duration(20), duration(3600), duration(7500), duration(1e6)]).toEqual(['0 min', 'under 1 min', '1 h', '2 h 5 min', '278 h']);
	const csv = toCsv([rec(1, '2026-02-10T12:00:00', 1.5, '=cmd "x", y')]);
	expect(csv).toContain(`"'=cmd ""x"", y",1,2026-02-10 12:00:00,2026-02-10 13:30:00,1.50,Recorded while playing\r\n`);
});
