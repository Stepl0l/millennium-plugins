import { afterEach, beforeEach, expect, test } from 'bun:test';

const g = globalThis as any;
g.window = g;
const box = () => ({ style: {}, setAttribute() {}, append() {}, addEventListener() {}, remove() {} });
g.document ??= { getElementById: () => null, createElement: box, body: { appendChild() {} } };
const store = new Map<string, string>();
g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
let shot: any, log: string[], codes: string[], same: any, deletes: any, stop: () => void;
const Screenshots = {
	GetLocalScreenshotPath: async (_: string, handle: number) => `C:\\Steam\\760\\remote\\7\\screenshots\\shot${handle}.jpg`,
	DeleteLocalScreenshots: async (r: any) => (log.push('delete ' + JSON.stringify(r)), deletes()),
};
// Only the waiting is shortened.
const realTimeout = setTimeout;
const s = await import('../frontend/screenshots');
const wait = () => new Promise((r) => realTimeout(r, 80));
const take = (handle: any, id = '7') => shot({ strOperation: 'written', unAppID: 7, details: { strGameID: id, hHandle: handle } });
const gone = (handle: number) => `delete [{"gameID":"7","rgHandles":[${handle}]}]`;

beforeEach(() => {
	store.clear();
	log = [];
	codes = [];
	same = () => true;
	deletes = () => ({ bSuccess: true });
	g.setTimeout = (f: any, ms: number) => realTimeout(f, ms / 200);
	g.App = { m_CurrentUser: { strSteamID: '76561190000000001' } };
	g.appStore = { GetAppOverviewByAppID: () => ({ display_name: 'Game' }) };
	g.SteamClient = { ...g.SteamClient, Screenshots, GameSessions: { ...g.SteamClient?.GameSessions, RegisterForScreenshotNotification: (cb: any) => ((shot = cb), { unregister() {} }) } };
	g.backend = {
		...g.backend,
		copy_screenshots: async () => (log.push('copy'), JSON.stringify({ code: codes.shift() ?? 'ok', copied: 1 })),
		screenshot_is_copied: async (_a: string, _i: string, _n: string, file: string) => (log.push('check ' + file), same(file)),
	};
	stop = s.watchScreenshots();
});
afterEach(() => {
	stop();
	g.setTimeout = realTimeout;
});

test('copies, checks, then deletes that one from Steam', async () => {
	take(0);
	await wait();
	expect(log).toEqual(['copy', 'check shot0.jpg', gone(0)]);
});
test('a burst is copied once and each one is checked', async () => {
	take(1); take(2);
	await wait();
	expect(log).toEqual(['copy', 'check shot1.jpg', gone(1), 'check shot2.jpg', gone(2)]);
});
test('ticking the option keeps Steam files', async () => {
	s.keepInSteam.set(true);
	take(1);
	await wait();
	expect(log).toEqual(['copy']);
});
test('nothing is copied or deleted when copying is off', async () => {
	s.autoCopy.set(false);
	take(1);
	await wait();
	expect(log).toEqual([]);
});
test('a copy that differs, or a check that fails, deletes nothing', async () => {
	same = (f: string) => { if (f === 'shot2.jpg') throw new Error('x'); return f === 'shot3.jpg'; };
	take(1); take(2); take(3);
	await wait();
	expect(log.filter((l) => l.startsWith('delete'))).toEqual([gone(3)]);
});
test('a failed copy deletes nothing until the second try works', async () => {
	codes = ['failed', 'ok'];
	take(1);
	await wait();
	expect(log).toEqual(['copy', 'copy', 'check shot1.jpg', gone(1)]);
});
test('two failed copies, or a full disk, delete nothing', async () => {
	codes = ['failed', 'failed'];
	take(1);
	await wait();
	codes = ['no-space'];
	take(2);
	await wait();
	expect(log).toEqual(['copy', 'copy', 'copy']);
});
test('no handle, or Steam refusing, is harmless', async () => {
	take(undefined);
	await wait();
	deletes = () => { throw new Error('no'); };
	take(1);
	await wait();
	expect(log).toEqual(['copy', 'copy', 'check shot1.jpg', gone(1)]);
});
