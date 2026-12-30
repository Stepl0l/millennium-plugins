// All games and achievements here are made up.
import { expect, test } from 'bun:test';
import { checkGame, cleanState, CONFIRM_MS, emptyState, messageFor, pickGames, readList, type Achievement, type State } from '../frontend/core';

const make = (ids: string, change: Partial<Achievement> = {}): Achievement[] =>
	ids.split('').map((id) => ({ id, name: `Name ${id}`, description: `Do ${id}`, hidden: false, achieved: true, ...change }));
const locked = (ids: string, change: Partial<Achievement> = {}) => make(ids, { achieved: false, ...change });

let now = 1_000_000;
async function check(state: State, lists: (Achievement[] | undefined)[], total?: number, unlocked = total, fresh = true) {
	now += 4 * CONFIRM_MS;
	let reads = 0;
	const outcome = await checkGame(state, {
		appid: 7, name: 'Test Game', now, fresh,
		progress: total === undefined ? undefined : { total, unlocked: unlocked! },
		read: async () => lists[Math.min(reads++, lists.length - 1)],
		pause: async () => {},
	});
	return outcome;
}
async function followed(ids = 'abc') {
	const state = emptyState();
	expect(await check(state, [make(ids)], ids.length)).toBe('added');
	return state;
}

test('starts following only finished games', async () => {
	const state = emptyState();
	expect(await check(state, [[...make('ab'), ...locked('c')]], 3, 2)).toBe('unfinished');
	expect(await check(state, [[]], 0)).toBe('unfinished');
	expect(await check(state, [make('abc')])).toBe('unfinished');
	expect(state.games).toEqual({});
	expect(await check(state, [make('abc')], 3)).toBe('added');
	expect(state.alerts).toEqual([]);
});

test('new achievements are reported once', async () => {
	const state = await followed();
	const grown = [...make('abc'), ...locked('d'), ...locked('e', { hidden: true })];
	expect(await check(state, [grown], 5, 3)).toBe('new');
	expect(state.alerts).toHaveLength(1);
	expect(state.alerts[0]).toMatchObject({ appid: 7, count: 2, seen: false });
	expect(state.alerts[0].items[0]).toMatchObject({ name: 'Name d', description: 'Do d', hidden: false });
	// Nothing about a hidden one is kept.
	expect(state.alerts[0].items[1]).toEqual({ id: 'e', name: '', description: '', hidden: true });
	expect(JSON.stringify(state)).not.toContain('Name e');
	for (let i = 0; i < 3; i++) expect(await check(state, [grown], 5, 3)).toBe('same');
	expect(await check(state, [[...grown, ...locked('f')]], 6, 3)).toBe('new');
	expect(state.alerts).toHaveLength(2);
});

test('works after saving and loading', async () => {
	const state = cleanState(JSON.parse(JSON.stringify(await followed())));
	expect(await check(state, [[...make('abc'), ...locked('d')]], 4, 3)).toBe('new');
	const again = cleanState(JSON.parse(JSON.stringify(state)));
	expect(await check(again, [[...make('abc'), ...locked('d')]], 4, 3)).toBe('same');
	expect(again.alerts).toEqual(state.alerts);
	expect(again.games[7].known).toEqual(state.games[7].known);
});

test('a second read must agree', async () => {
	const state = await followed();
	const grown = [...make('abc'), ...locked('d')];
	expect(await check(state, [grown, make('abc')], 3)).toBe('late');
	expect(await check(state, [grown, undefined], 3)).toBe('late');
	expect(await check(state, [grown, [...grown, ...locked('e')]], 3)).toBe('late');
	expect(state.alerts).toEqual([]);
	expect(await check(state, [grown], 4, 3)).toBe('new');
});

test('missing, empty and partial lists change nothing', async () => {
	const state = await followed();
	const before = JSON.stringify(state.games[7].known);
	expect(await check(state, [undefined], 3)).toBe('late');
	expect(await check(state, [make('ab')], 3)).toBe('late');
	expect(await check(state, [make('ab')], 3, 3, false)).toBe('late');
	expect(await check(state, [[...make('a'), ...locked('x')]], 3)).toBe('late');
	expect(JSON.stringify(state.games[7].known)).toBe(before);
	expect(await check(state, [make('abc')], 3)).toBe('same');
	expect(await check(state, [make('abc')], 0)).toBe('late'); // Zero is no answer
	expect(await check(state, [make('abc')], 3)).toBe('same');
	expect(state.alerts).toEqual([]);
});

test('removed ones, also when they come back, are not new', async () => {
	const state = await followed();
	expect(await check(state, [make('ab')], 2)).toBe('same');
	expect(await check(state, [make('abc')], 3)).toBe('same');
	expect(state.alerts).toEqual([]);
});

test('renamed ones are not new', async () => {
	const state = await followed();
	expect(await check(state, [make('abc', { name: 'Other words' })], 3)).toBe('same');
	const again = await followed();
	// New identifier, same name, reset to locked.
	expect(await check(again, [[...make('ab'), ...locked('z', { name: 'name C' })]], 3, 2)).toBe('same');
	// New identifier and new name, still unlocked.
	const third = await followed();
	expect(await check(third, [make('abz')], 3)).toBe('same');
	expect([...state.alerts, ...again.alerts, ...third.alerts]).toEqual([]);
	// One removed and a different, locked one added: that is new.
	const swapped = await followed();
	expect(await check(swapped, [[...make('ab'), ...locked('z')]], 3, 2)).toBe('new');
});

test("Steam's total grows first: number after it lasts, names later, one alert", async () => {
	const state = await followed();
	expect(await check(state, [make('abc')], 5, 3)).toBe('same');
	expect(state.alerts).toEqual([]);
	expect(await check(state, [make('abc')], 5, 3)).toBe('new');
	expect(state.alerts[0]).toMatchObject({ count: 2, items: [] });
	expect(await check(state, [make('abc')], 5, 3)).toBe('same');
	expect(await check(state, [[...make('abc'), ...locked('de')]], 5, 3)).toBe('same');
	expect(state.alerts).toHaveLength(1);
	expect(state.alerts[0].items.map((item) => item.id)).toEqual(['d', 'e']);
});

test('a total that jumps up for a moment is ignored', async () => {
	const state = await followed();
	await check(state, [make('abc')], 9, 3);
	await check(state, [make('abc')], 3);
	await check(state, [make('abc')], 9, 3);
	expect(state.alerts).toEqual([]);
});

test('the list grows first and a late total is not a second alert', async () => {
	const state = await followed();
	const grown = [...make('abc'), ...locked('de')];
	expect(await check(state, [grown], 3)).toBe('new');
	for (const total of [3, 4, 5, 5, 5]) expect(await check(state, [grown], total, 3)).toBe('same');
	expect(state.alerts).toHaveLength(1);
});

test('when the two numbers differ, following starts only after they stay the same', async () => {
	// More listed than counted, then the count catches up.
	const state = emptyState();
	const list = [...make('abc'), ...locked('de')];
	expect(await check(state, [list], 3, 3, false)).toBe('late');
	expect(await check(state, [list], 3)).toBe('waiting');
	expect(await check(state, [list], 3)).toBe('added');
	for (let i = 0; i < 3; i++) expect(await check(state, [list], 5, 3)).toBe('same');
	// Fewer listed than counted, then the list catches up.
	const other = emptyState();
	expect(await check(other, [make('abc')], 4)).toBe('waiting');
	expect(await check(other, [make('abc')], 4)).toBe('added');
	expect(await check(other, [make('abcd')], 4)).toBe('same');
	expect([...state.alerts, ...other.alerts]).toEqual([]);
	// Not within the hour, however often the user checks.
	const third = emptyState();
	await check(third, [list], 3);
	now -= 4 * CONFIRM_MS - 5000;
	expect(await check(third, [list], 3)).toBe('waiting');
});

test('without a fresh total, new ones in the list still count', async () => {
	const state = await followed();
	expect(await check(state, [make('abc')], 3, 3, false)).toBe('late');
	expect(await check(state, [[...make('abc'), ...locked('d')]], 3, 3, false)).toBe('new');
});

test("reads Steam's answer carefully", () => {
	const item = (id: any, more = {}) => ({ strID: id, strName: 'N', strDescription: 'D', bAchieved: true, bHidden: false, ...more });
	const read = (rgAchievements: any, result = 1) => readList({ result, data: { rgAchievements } });
	expect(read([item('a'), item('b', { bHidden: true })])).toHaveLength(2);
	for (const bad of [undefined, null, [], {}, [item('')], [item(5)], [item('a'), item('a')], [null], [item('a', { bAchieved: undefined })]]) {
		expect(read(bad)).toBeUndefined();
	}
	expect(read([item('a')], 2)).toBeUndefined();
	expect(readList(undefined)).toBeUndefined();
});

test('odd identifiers are safe', async () => {
	const state = emptyState();
	const list = (ids: string[], achieved = true) => ids.map((id) => ({ id, name: id, description: '', hidden: false, achieved }));
	await check(state, [list(['constructor', '__proto__'])], 2);
	const loaded = cleanState(JSON.parse(JSON.stringify(state)));
	expect(await check(loaded, [list(['constructor', '__proto__'])], 2)).toBe('same');
	expect(await check(loaded, [[...list(['constructor', '__proto__']), ...list(['toString'], false)]], 3, 2)).toBe('new');
});

test('damaged records lose only the damaged parts', () => {
	for (const raw of [undefined, null, 5, [], { games: [], alerts: {} }]) expect(cleanState(raw)).toEqual(emptyState());
	const state = cleanState({ games: { 1: { name: 'A', known: { a: { name: 'x' } } }, 2: { known: {} }, 3: null, x: {} }, alerts: [null, { id: 'q', appid: 1, items: [null, { id: 'd' }] }] });
	expect(Object.keys(state.games)).toEqual(['1']);
	expect(state.alerts).toHaveLength(1);
	expect(state.alerts[0].count).toBe(1);
});

test('takes turns', () => {
	const state = emptyState();
	for (let i = 1; i <= 30; i++) state.games[i] = { name: '', known: {}, since: 0, checked: i, steamTotal: 1, ahead: 0, behind: 0 };
	expect(pickGames(state, [1, 2, 100, 101], new Map(), 5)).toEqual([100, 101, 1, 2, 3]);
	expect(pickGames(state, [100], new Map([[1, 99], [2, 99]]), 3)).toEqual([100, 3, 4]);
	expect(pickGames(state, [100, 101], new Map(), Infinity)).toHaveLength(32);
});

test('message words', () => {
	const alert = (name: string, count: number, items: any[] = []) => ({ id: name, appid: 1, name, found: 0, count, items, seen: false });
	expect(messageFor([])).toBeUndefined();
	expect(messageFor([alert('A', 1)])).toEqual({ title: 'A: 1 new achievement', body: 'Steam has not listed their names yet.' });
	expect(messageFor([alert('A', 5, [{ id: 'x', name: 'X' }, { id: 'y', hidden: true }])])!.body).toBe('X, Hidden achievement and 3 more');
	expect(messageFor(['A', 'B', 'C', 'D'].map((n) => alert(n, 1)))!.body).toBe('A, B, C and 1 more');
});
