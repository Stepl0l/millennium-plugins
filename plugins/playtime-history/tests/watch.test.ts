// The whole recording side against a pretend Steam and backend, with a fake clock.
import { expect, test } from 'bun:test';
import { parseHistory } from '../frontend/recorder';

const g = globalThis as any;
let wall = new Date('2026-12-01T18:00:00').getTime(), steady = 0;
let timers: { at: number; every?: number; work: () => void; id: number }[] = [], ids = 1;
g.window = { setTimeout: (work: any, ms = 0) => (timers.push({ at: steady + ms, work, id: ids }), ids++), setInterval: (work: any, ms: number) => (timers.push({ at: steady + ms, every: ms, work, id: ids }), ids++), clearTimeout: (id: number) => (timers = timers.filter((t) => t.id !== id)) };
Date.now = () => wall;
performance.now = () => steady;
const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
async function pass(ms: number) {
	const end = steady + ms;
	for (;;) {
		const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
		if (!next) break;
		wall += next.at - steady; steady = next.at;
		if (next.every) next.at += next.every; else timers = timers.filter((t) => t !== next);
		next.work(); await settle();
	}
	wall += end - steady; steady = end;
}
let session: any, disk: Record<string, any>, fail = false, version = '0.1.0';
const app = (appid: number, name: string, minutes = 0) => ({ appid, display_name: name, minutes_playtime_forever: minutes, minutes_playtime_last_two_weeks: 0, rt_last_time_played: 0 });
let apps = [app(100, 'Alpha', 500), app(200, 'Beta', 10), app(3e9, 'Emulator')];
Object.assign(g.window, {
	App: { m_CurrentUser: { strSteamID: '' } },
	appStore: { get allApps() { return apps; }, GetAppOverviewByAppID: (id: number) => apps.find((a) => a.appid === id) },
	SteamUIStore: { RunningApps: [] as any[] },
	SteamClient: { GameSessions: { RegisterForAppLifetimeNotifications: (cb: any) => ((session = cb), { unregister: () => (session = undefined) }) } },
});
const signIn = (n: number) => (g.window.App.m_CurrentUser.strSteamID = String(76561197960265728n + BigInt(n)));
const box = (account: string) => (disk[account] ??= { history: '' });
const ok = (more = {}) => { if (fail) return '{"code":"failed"}'; return JSON.stringify({ code: 'ok', ...more }); };
g.backend = {
	get_version: async () => version,
	load_history: async (a: string) => ok({ folder: 'F', ...box(a) }),
	append_history: async (a: string, _y: number, lines: string) => { if (!fail) box(a).history += lines + '\n'; return ok(); },
	save_state: async (a: string, t: string) => { if (!fail) box(a).state = t; return ok(); },
	save_playing: async (a: string, t: string) => { if (!fail) box(a).playing = t; return ok(); },
	delete_history: async (a: string) => { disk[a] = { history: '' }; return ok(); },
};
const { Watcher } = await import('../frontend/watch');
const event = async (unAppID: number, nInstanceID: number, bRunning: boolean) => { session({ unAppID, nInstanceID, bRunning }); await settle(); };
const on = (a: string) => parseHistory(box(a).history).records.map((r) => [r.game, r.kind, Math.round(r.seconds / 60)]);
const M = 60_000;

test('from sign-in to history on disk', async () => {
	disk = {}; signIn(0); g.window.App.m_CurrentUser.strSteamID = '';
	const w = new Watcher(); await settle();
	expect(w.status).toBe('signed-out');
	signIn(5); version = '0.0.9'; await pass(5000);
	expect(w.status).toBe('restart');
	version = '0.1.0'; await event(100, 1, true); await pass(5000);
	expect(w.status).toBe('ready'); // the game that started meanwhile is picked up
	await pass(10 * M); expect(w.records()[0].seconds).toBeGreaterThan(590);
	await event(100, 1, false);
	expect(on('5')).toEqual([['Alpha', 'played', 10]]);
	// A non-Steam game arrives as app 0 and is named once Steam lists it.
	await event(0, 2, true); await pass(2000); g.window.SteamUIStore.RunningApps = [apps[2]]; await pass(5 * M); g.window.SteamUIStore.RunningApps = []; await event(0, 2, false);
	expect(on('5')[1]).toEqual(['Emulator', 'played', 5]);
	// Play on another PC shows up in the next check.
	apps[1] = { ...apps[1], minutes_playtime_forever: 70, rt_last_time_played: (wall + 3 * 3600_000) / 1000 };
	await pass(7 * 3600_000);
	expect(on('5')).toContainEqual(['Beta', 'unseen', 60]);
	expect(on('5')).toHaveLength(3);
	// A failed save is kept and tried again.
	await event(200, 3, true); await pass(3 * M); fail = true; await event(200, 3, false);
	expect(w.saveFailed).toBe(true); expect(on('5')).toHaveLength(3); expect(w.records()).toHaveLength(4);
	fail = false; await pass(M);
	expect(w.saveFailed).toBe(false); expect(on('5')).toHaveLength(4);
	// Another account gets its own history; the first one's session is kept.
	await event(100, 4, true); await pass(4 * M); signIn(6); await pass(2 * M);
	expect(w.records().every((r) => r.app === 100)).toBe(true); expect(on('6')).toEqual([]);
	await event(100, 4, false); expect(on('6')).toHaveLength(1); w.stop();
	expect(session).toBeUndefined(); expect(timers).toHaveLength(0);
	signIn(5); const again = new Watcher(); await settle();
	expect(on('5')[4]).toEqual(['Alpha', 'played', 5]);
	// Steam restarts its page mid-game: the running game is adopted.
	g.window.SteamUIStore.RunningApps = [apps[0]]; again.stop(); const third = new Watcher(); await settle(); await pass(6 * M); await event(100, 9, false);
	expect(on('5')[5]).toEqual(['Alpha', 'played', 6]);
	expect(await third.deleteHistory()).toBe('ok'); await settle();
	expect(third.records()).toEqual([]); expect(on('5')).toEqual([]);
	third.stop();
});
