import { beforeEach, expect, mock, test } from 'bun:test';
import { big, replies, type Entry } from './made_up';

// Waits run 1000 times faster; the length asked for is recorded.
const g = globalThis as any;
g.window = g;
const realTimeout = g.setTimeout;
let waits: number[] = [];
g.setTimeout = (work: any, ms = 0) => (waits.push(ms), realTimeout(work, ms / 1000));
const store = new Map<string, string>();
let full = false;
g.localStorage = {
	getItem: (k: string) => store.get(k) ?? null,
	setItem: (k: string, v: string) => {
		if (full) throw new Error('quota');
		store.set(k, v);
	},
};

const ID = '76561190000000001'; // Made up.
type Answer = { result: number; fields?: any };
let client: ((after: string) => Answer) | undefined, web: (after: string) => string, badges: (appid: number) => Answer;
let sent: string[], webCalls: string[], version: string;

class Envelope {
	constructor(readonly body: any) {}
	static InitFromObject(type: any, fields: any) {
		return new Envelope(type.fromObject?.(fields) ?? fields);
	}
}
const reply = (answer: Answer) => ({ GetEResult: () => answer.result, Body: () => ({ fields: answer.fields, toObject: () => answer.fields }) });
const player = {
	GetGameBadgeLevels: (transport: any, fields: any) => transport.SendMsg('Player.GetGameBadgeLevels#1', new Envelope({ fields }), class {}),
	RemoveFriend: () => {
		throw new Error('must never be used');
	},
};
mock.module('millennium', () => ({ findModuleExport: (filter: any) => (client ? [{}, null, player].find(filter) : undefined) }));
g.backend = {
	get_version: async () => version,
	get_public_page: async (_id: string, _lang: string, after: string) => (webCalls.push(after), web(after)),
};
const { cancel, check, getState, load, subscribe } = await import('../frontend/scan');

const pagesFrom = (entries: Entry[]) => {
	const pages = replies(entries);
	return (after: string) => (after ? pages[pages.findIndex((page) => page.last_assetid === after) + 1] : pages[0]);
};
const have = (entries: Entry[]) => {
	const page = pagesFrom(entries);
	client = (after) => ({ result: 1, fields: page(after) });
};
beforeEach(() => {
	[waits, sent, webCalls, version, full] = [[], [], [], '0.4.0', false];
	store.clear();
	web = () => '403\nnull';
	badges = () => ({ result: 1, fields: { player_level: 1, badges: [] } });
	g.App = {
		m_CurrentUser: { strSteamID: ID },
		m_cm: {
			logged_on: true,
			GetServiceTransport: () => ({
				SendMsg: async (name: string, message: any) => {
					sent.push(name);
					const fields = message.body.fields;
					return reply(name.startsWith('Econ') ? client!(fields.start_assetid ?? '') : badges(fields.appid));
				},
			}),
		},
	};
	g.badgeStore = undefined;
	g.SteamClient = { Settings: { GetCurrentLanguage: async () => 'english' } };
	have([{ classid: '1', copies: 3 }]);
	load();
});
const viaWeb = (answer: (after: string) => string) => ((client = () => ({ result: 2 })), (web = answer));

test('nothing is read until asked', () => expect([sent, webCalls, getState()]).toEqual([[], [], { result: undefined }]));
// First of the checks, because the plugin remembers Steam's service once it has found it.
test('public address: used when the client has no such service, and paged', async () => {
	const page = pagesFrom(big());
	client = undefined;
	web = (after) => `200\n${JSON.stringify(page(after))}`;
	await check();
	const { result } = getState();
	expect([result!.read, webCalls]).toEqual([5000, ['', '1000', '2000', '3000', '4000']]);
	expect(result!.unreadGames).toBe(result!.games);
});
test('5,000 items through the client: paged, with pauses, then badges', async () => {
	have(big());
	const seen: string[] = [];
	const stop = subscribe(() => seen.push(getState().progress ?? ''));
	await check();
	stop();
	const { result, problem } = getState();
	expect([problem, result!.read, result!.items.length, webCalls.length]).toEqual([undefined, 5000, 1250, 0]);
	expect(sent.filter((name) => name.startsWith('Econ')).length).toBe(5);
	expect(waits.filter((ms) => ms === 1500).length).toBe(4);
	expect(waits.filter((ms) => ms === 250).length).toBe(result!.games + 2); // Two more before it gives up on card lists.
	expect(seen.some((text) => /1.000 of 5.000/.test(text)) && seen.some((text) => text.startsWith('Checking badge levels: 2 of'))).toBe(true);
	expect(new Set(sent)).toEqual(new Set(['Econ.GetInventoryItemsWithDescriptions#1', 'Player.GetGameBadgeLevels#1']));
});
test('badge levels: foil is told apart and other badge series are ignored', async () => {
	have([{ classid: '1', copies: 1 }, { classid: '2', copies: 2, foil: true }]);
	badges = () => ({ result: 1, fields: { badges: [{ level: 5, series: 1, border_color: 0 }, { level: 1, series: 2, border_color: 1 }] } });
	await check();
	expect(getState().result!.items.map((x) => [x.classid, x.spare, x.level])).toEqual([['1', 1, 5], ['2', 1, 0]]);
});
const five = (copies: number, more: object = {}) => Array.from({ length: 5 }, (_, i) => ({ classid: String(i + 1), copies, name: `Card ${i + 1}`, ...more }));
test('card sets come from the client, are saved, and only useful games are asked for', async () => {
	const asked: number[] = [];
	g.badgeStore = { GetBadgeData: (appid: number) => (asked.push(appid), asked.length < 3 ? {} : { rgCards: Array.from({ length: 5 }, (_, i) => ({ strTitle: `Card ${i + 1}`, strName: '', strMarketHash: `10-Card ${i + 1}` })) }) };
	have([...five(3), { classid: '9', copies: 9, appid: 11 }]);
	await check();
	expect([...new Set(asked)]).toEqual([10]);
	expect(getState().result!.sets).toEqual([{ appid: 10, game: 'Game 10', foil: false, have: 5, size: 5, ready: 3 }]);
	expect(getState().result!.items.map((x) => x.classid)).toEqual(['9']);
	load();
	expect(getState().result!.sets!.length).toBe(1);
});
test('no card list: the rest of the check still works, and says how many are missing', async () => {
	have(five(2));
	await check();
	expect([getState().problem, getState().result!.sets, getState().result!.unreadSets, getState().result!.items.length]).toEqual([undefined, [], 1, 5]);
});
test('unreadable badges: duplicates only, and it stops asking', async () => {
	have(Array.from({ length: 9 }, (_, i) => ({ classid: String(i + 1), copies: 2, appid: 10 + i })));
	badges = () => ({ result: 2 });
	await check();
	const { result } = getState();
	expect([result!.games, result!.unreadGames, result!.items.length]).toEqual([9, 9, 9]);
	expect(sent.filter((name) => name.startsWith('Player')).length).toBe(3);
});
test('rate limit: backs off, then carries on', async () => {
	let refusals = 2;
	client = () => (refusals-- > 0 ? { result: 84 } : { result: 1, fields: pagesFrom([{ classid: '1', copies: 2 }])('') });
	await check();
	expect(getState().result!.items.length).toBe(1);
	expect(waits.filter((ms) => [15_000, 45_000].includes(ms))).toEqual([15_000, 45_000]);
	expect(webCalls).toEqual([]);
});
test('429 from the public address: backs off, then gives up and says so', async () => {
	viaWeb(() => '429\nnull');
	await check();
	expect(webCalls.length).toBe(4);
	expect(waits.filter((ms) => [15_000, 45_000, 90_000].includes(ms))).toEqual([15_000, 45_000, 90_000]);
	expect(getState().problem).toMatch(/fewer requests/);
});
test('each kind of failure gets its own message and keeps the last list', async () => {
	await check();
	const kept = getState().result;
	const cases: [string, RegExp][] = [
		['403\nnull', /only works while your inventory is public/], ['0\n', /could not be reached/], ['500\nnull', /had a problem/],
		['200\n', /not in the form/], ['200\nnull', /not in the form/], ['200\n{"assets":[{"ass', /not in the form/], ['200\n<html>', /not in the form/],
		['200\n{"success":1,"items":[]}', /not in the form/], ['400\n', /not in the form/], ['302\n', /not in the form/], ['nonsense', /not in the form/],
	];
	for (const [text, message] of cases) {
		viaWeb(() => text);
		await check();
		expect(getState().problem).toMatch(message);
		expect(getState().result).toBe(kept!);
	}
	version = '0.0.9';
	await check();
	expect(getState().problem).toMatch(/full restart/);
});
test('offline and signed out', async () => {
	g.App.m_cm.logged_on = false;
	await check();
	expect(getState().problem).toMatch(/could not be reached/);
	expect(webCalls).toEqual([]);
	g.App.m_CurrentUser = undefined;
	await check();
	expect(getState().problem).toMatch(/Nobody is signed in/);
});
test('empty inventory, both ways', async () => {
	client = () => ({ result: 1, fields: {} });
	await check();
	expect([getState().problem, getState().result!.read]).toEqual([undefined, 0]);
	viaWeb(() => '200\n{"total_inventory_count":0,"success":1,"rwgrsn":-2}');
	await check();
	expect([getState().problem, getState().result!.read]).toEqual([undefined, 0]);
});
test('paging that never moves on is stopped', async () => {
	const [page] = replies([{ classid: '1', copies: 2 }]);
	viaWeb(() => `200\n${JSON.stringify({ ...page, more_items: 1, last_assetid: '2' })}`);
	await check();
	expect(webCalls.length).toBe(2);
	expect(getState().problem).toMatch(/not in the form/);
});
test('cancel stops at once, even with no reply, and a second check cannot overlap', async () => {
	g.App.m_cm.GetServiceTransport = () => ({ SendMsg: (name: string) => (sent.push(name), new Promise(() => {})) });
	const first = check();
	await new Promise((done) => realTimeout(done, 5));
	await check();
	expect(sent.length).toBe(1);
	cancel();
	await first;
	expect([getState().note, getState().progress]).toEqual(['Check cancelled.', undefined]);
});
test('the list is saved for this user only, survives damage and a full store', async () => {
	await check();
	load();
	expect(getState().result!.items.length).toBe(1);
	g.App.m_CurrentUser.strSteamID = '76561190000000002';
	load();
	expect(getState().result).toBeUndefined();
	store.set('surplus-finder.result.76561190000000002', '{"items":[');
	load();
	expect(getState().result).toBeUndefined();
	full = true;
	await check();
	expect([getState().result!.items.length, getState().note]).toEqual([1, expect.stringMatching(/no room/)]);
});
test('the source can only read', async () => {
	const files = [...new Bun.Glob('{frontend,backend}/**/*.{ts,tsx,lua}').scanSync(`${import.meta.dir}/..`)];
	expect(files.length).toBeGreaterThan(6);
	const all = (await Promise.all(files.map((file) => Bun.file(`${import.meta.dir}/../${file}`).text()))).join('\n');
	expect([...all.matchAll(/['"`]([A-Za-z]+\.[A-Za-z]+#1)/g)].map((match) => match[1])).toEqual(['Econ.GetInventoryItemsWithDescriptions#1']);
	expect(all).not.toMatch(/http\.(post|put|delete|request)|fetch\(|XMLHttpRequest|cookie|token|sessionid|tradeoffer|sellitem|grindintogoo|craftbadge|SendNotification/i);
});
