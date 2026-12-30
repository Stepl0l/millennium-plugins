import { afterEach, beforeEach, expect, test } from 'bun:test';

const g = globalThis as any;
g.window = g;
const store = new Map<string, string>();
g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
let session: any, calls: any[][], reply: any, mixer: any, stop: () => void;
g.SteamClient = { ...g.SteamClient, GameSessions: { RegisterForAppLifetimeNotifications: (cb: any) => ((session = cb), { unregister() {} }) } };
const v = await import('../frontend/volume');
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const game = (id: number, on: boolean) => session({ unAppID: id, nInstanceID: 1, bRunning: on });

beforeEach(() => {
	store.clear();
	calls = [];
	mixer = undefined;
	reply = async () => '{"code":"ok","changed":0}';
	g.backend = { ...g.backend, set_game_volume: (...a: any[]) => (calls.push(a), reply()), get_game_volume: async () => JSON.stringify({ code: 'ok', sounds: mixer }) };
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

// Runs one game for `looks` two-second looks at the mixer, on a pretend clock.
async function play(looks: any[][], before?: () => void) {
	const realNow = Date.now, realTimeout = g.setTimeout;
	let now = 1e12;
	const queue: (() => any)[] = [];
	Date.now = () => now;
	g.setTimeout = (work: any) => queue.push(work);
	try {
		before?.();
		game(1, true);
		for (const sounds of looks) {
			mixer = sounds;
			await queue.shift()!();
			now += 2000;
		}
		game(1, false);
	} finally {
		Date.now = realNow;
		g.setTimeout = realTimeout;
	}
}
const at = (percent: number, name = 'a') => [{ name, percent }];
const steady = (percent: number, n = 9) => Array(n).fill(at(percent));

test('a level changed while playing becomes the starting volume', async () => {
	await play([...steady(100), at(35), at(35)]);
	expect(v.ownLevel(1)).toBe(35);
	await play([...steady(35), at(60)]);
	expect(v.ownLevel(1)).toBe(60);
	expect(v.ownLevel(2)).toBe(undefined);
});
test("the game's own changes while it loads are not kept, nor is silence", async () => {
	await play([at(100), at(50), at(80), ...steady(80)]);
	expect(v.ownLevel(1)).toBe(undefined);
	await play([...steady(80), at(0)]);
	expect(v.ownLevel(1)).toBe(undefined);
	await play([...steady(80), [...at(80), ...at(100, 'b')], [...at(80), ...at(30, 'b')]]);
	expect(v.ownLevel(1)).toBe(undefined);
});
test('nothing is kept when turned off, or for a game set to be left alone', async () => {
	v.setRemembers(false);
	await play([...steady(100), at(35)]);
	expect(v.ownLevel(1)).toBe(undefined);
	v.setLevelForAll(50);
	expect(v.remembers()).toBe(false);
	v.setRemembers(true);
	v.setOwnLevel(1, null);
	await play([...steady(100), at(35)]);
	expect(v.ownLevel(1)).toBe(null);
});
test("choosing in Toolkit while playing is not mistaken for a change by hand", async () => {
	v.setLevelForAll(20);
	v.setOwnLevel(1, 70);
	const looks = steady(70);
	reply = async () => '{"code":"ok","changed":1}';
	let n = 0;
	const list = [...looks, at(20), at(20)].map((x) => x);
	Object.defineProperty(list, 9, { get: () => (n++ || (v.setOwnLevel(1, undefined), v.applyNow(1)), at(20)) });
	await play(list);
	expect(v.ownLevel(1)).toBe(undefined);
});
