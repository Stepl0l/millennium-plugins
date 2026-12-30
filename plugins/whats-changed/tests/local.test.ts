import { beforeEach, expect, test } from 'bun:test';

const values = new Map<string, string>();
const opened: string[] = [];
const g = globalThis as any;
g.window = g;
g.localStorage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) };
g.SteamClient = { System: { OpenInSystemBrowser: (link: string) => opened.push(link) } };
const { isSteamLink, openSteamLink, currentAppId, lastPlayed } = await import('../frontend/steam');
const store = await import('../frontend/store');
const { clearNews, getPosts } = await import('../frontend/feed');

beforeEach(() => {
	values.clear();
	clearNews();
});

test('only https links on Steam are opened', () => {
	expect(isSteamLink('https://store.steampowered.com/news/app/7/view/42')).toBe(true);
	for (const link of [
		'http://store.steampowered.com/',
		'https://store.steampowered.com.evil.example/',
		'https://evil.example/store.steampowered.com',
		'https://store.steampowered.com@evil.example/',
		'https://user@store.steampowered.com/',
		'steam://run/7',
		'javascript:alert(1)',
		'',
	]) {
		expect([link, openSteamLink(link)]).toEqual([link, false]);
	}
	expect(opened).toEqual([]);
});

test('reads the open page and last played time', () => {
	const at = (pathname: string) => (g.MainWindowBrowserManager = { m_lastLocation: { pathname } });
	at('/library/app/440');
	expect(currentAppId()).toBe(440);
	at('/library/app/3000000000');
	expect(currentAppId()).toBeNull();
	at('/library/home');
	expect(currentAppId()).toBeNull();
	g.appStore = { GetAppOverviewByAppID: (id: number) => ({ 1: { rt_last_time_played: 86400 }, 2: { rt_last_time_played: 1.7e9 } })[id] };
	expect([lastPlayed(1), lastPlayed(2), lastPlayed(3)]).toEqual([0, 1.7e9, 0]);
});

test('settings and visits have safe defaults and survive damage', () => {
	expect([store.enabled.get(), store.minimumDays.get()]).toEqual([true, 7]);
	store.minimumDays.set(0);
	expect(store.minimumAway()).toBe(0);
	store.writeVisit(7, { since: 5, until: 6 });
	expect(store.readVisit(7)).toEqual({ since: 5, until: 6 });
	for (const text of ['', '{', 'null', '[]', '{"since":"x","seen":-1}']) {
		for (const key of values.keys()) values.set(key, text);
		expect(store.readVisit(7)).toEqual({});
	}
	expect(store.minimumDays.get()).toBe(7);
});

test('news is fetched once an hour, and failures are tried again after a minute', async () => {
	let calls = 0;
	let reply = '{"status":"none"}';
	g.backend = { get_news: async () => (calls++, reply) };
	const real = Date.now;
	let now = real();
	Date.now = () => now;
	try {
		await Promise.all([getPosts(7), getPosts(7)]);
		now += 59 * 60000;
		await getPosts(7);
		expect(calls).toBe(1);
		now += 2 * 60000;
		reply = '{"status":"error"}';
		expect(getPosts(7)).rejects.toThrow();
		await Bun.sleep(1);
		expect(calls).toBe(2);
		await getPosts(7).catch(() => {});
		expect(calls).toBe(2);
		now += 61000;
		reply = '{"status":"none"}';
		expect(await getPosts(7)).toEqual([]);
		expect(calls).toBe(3);
	} finally {
		Date.now = real;
	}
});
