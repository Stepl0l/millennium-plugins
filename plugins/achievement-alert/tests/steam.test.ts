// Runs our refresh against Steam's own progress code, read from the installed client. Games are made up.
import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'fs';

const dir = 'C:/Program Files (x86)/Steam/steamui/';
const pattern = /(QueueCacheUpdate\(e\)\{this\.m_mapQueuedCacheMisses\.has.*?)OnAchievementNotification\(e\)\{/;
let body = '';
if (existsSync(dir)) {
	for (const file of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
		const code = readFileSync(dir + file, 'utf8');
		if (code.includes('window.appAchievementProgressCache=') && code.includes('groups_completed_base')) body = code.match(pattern)?.[1] ?? '';
	}
}
(globalThis as any).window = globalThis;
(globalThis as any).document = {};
const steam = await import('../frontend/steam');

function client(answer: (ids: number[]) => any[]) {
	const requests: number[][] = [];
	const names: any = {
		PA: { Debug() {} }, yge: 0, Ot: (f: any) => f(), FA: class { mapCache = new Map(); },
		m9: { GetAppOverviewByAppID: (id: number) => (id < 100 ? { appid: id, rt_last_time_played: 5 } : undefined) },
		dn: { Init: () => { const ids: number[] = []; return { ids, Body: () => ({ set_steamid() {}, set_include_unvetted_apps() {}, add_appids: (id: number) => ids.push(id) }) }; } },
		nu: { GetAchievementsProgress: async (_: any, e: any) => { requests.push(e.ids); const list = answer(e.ids); return { Body: () => ({ achievement_progress: () => list.map((x) => ({ appid: () => x.appid, cache_time: () => 1, set_cache_time() {}, toObject: () => x })) }) }; } },
	};
	const cache = new Function(...Object.keys(names), `return new (class { m_mapQueuedCacheMisses = new Map; m_CMInterface = { steamid: { ConvertTo64BitString() {} }, GetServiceTransport() {} }; m_cacheUpdateTimer; m_achievementProgress = { mapCache: new Map([[1, { appid: 1, unlocked: 3, total: 3 }]]) }; SaveCacheFile() {} ${body} })`)(...Object.values(names));
	Object.assign(globalThis, { appAchievementProgressCache: cache, appStore: names.m9 });
	return { cache, requests };
}

test.skipIf(!body)('one request, and only answered games count as fresh', async () => {
	const { requests } = client((ids) => ids.filter((id) => id !== 2).map((appid) => ({ appid, unlocked: 3, total: 5 })));
	const fresh = await steam.refreshProgress([1, 2, 3, 500]);
	expect(requests).toEqual([[1, 2, 3]]);
	expect([...fresh].sort()).toEqual([1, 3]);
	expect(steam.progressOf(1)).toEqual({ unlocked: 3, total: 5 });
}, 30000);

test.skipIf(!body)('a failed request does not block the next one', async () => {
	let online = false;
	const { requests, cache } = client((ids) => { if (!online) return null as any; return ids.map((appid) => ({ appid, unlocked: 1, total: 1 })); });
	const request = cache.RequestCacheUpdate.bind(cache);
	cache.RequestCacheUpdate = () => request().catch(() => {});
	expect((await steam.refreshProgress([1])).size).toBe(0);
	expect(cache.m_mapQueuedCacheMisses.size).toBe(0);
	online = true;
	expect([...(await steam.refreshProgress([1]))]).toEqual([1]);
	expect(requests).toHaveLength(2);
}, 40000);

test('says so if Steam no longer has this', async () => {
	Object.assign(globalThis, { appAchievementProgressCache: undefined });
	expect((await steam.refreshProgress([1])).size).toBe(0);
	expect(steam.allProgress()).toEqual([]);
});

test('was able to test against the installed client', () => expect(body.length).toBeGreaterThan(100));
