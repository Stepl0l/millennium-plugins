import { afterEach, beforeEach, expect, test } from 'bun:test';

const g = globalThis as any;
g.window = g;
const store = new Map<string, string>();
g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
let session: any, calls: any[][], reply: any, stop: () => void;
g.SteamClient = { ...g.SteamClient, GameSessions: { RegisterForAppLifetimeNotifications: (cb: any) => ((session = cb), { unregister() {} }) } };
const v = await import('../frontend/volume');
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const game = (id: number, on: boolean) => session({ unAppID: id, nInstanceID: 1, bRunning: on });

beforeEach(() => {
	store.clear();
	calls = [];
	reply = async () => '{"code":"ok","changed":0}';
	g.backend = { ...g.backend, set_game_volume: (...a: any[]) => (calls.push(a), reply()) };
	stop = v.watchVolume();
});
afterEach(() => stop());

test('off by default: nothing is touched', async () => {
	game(1, true);
	await wait(50);
	expect(calls).toEqual([]);
});
test("a game's own level wins over the level for all games", async () => {
	v.setLevelForAll(40);
	v.setOwnLevel(1, 10);
	v.setOwnLevel(2, null);
	[1, 2, 3].forEach((id) => game(id, true));
	await wait(50);
	expect(calls).toEqual([[1, 10, false], [3, 40, false]]);
	v.setOwnLevel(1, undefined);
	expect(v.levelFor(1)).toBe(40);
});
test('stops when the game closes, and after repeated failures', async () => {
	v.setLevelForAll(20);
	game(1, true);
	await wait(20);
	game(1, false);
	await wait(350);
	expect(calls.length).toBe(1);
	reply = async () => { throw Error('old backend'); };
	game(2, true);
	await wait(1900);
	expect(calls.length).toBe(6);
});
test('a changed setting is used at once only while the game runs', async () => {
	v.setOwnLevel(1, 0);
	v.applyNow(1);
	expect(calls).toEqual([]);
	game(1, true);
	v.applyNow(1);
	expect(calls).toEqual([[1, 0, true]]);
});
test('damaged settings count as not set', () => {
	for (const bad of ['{', 'null', '{"all":900,"games":5}', '{"all":"5"}']) {
		store.set('game-toolkit.volume', bad);
		expect(v.levelFor(1)).toBe(null);
	}
});
