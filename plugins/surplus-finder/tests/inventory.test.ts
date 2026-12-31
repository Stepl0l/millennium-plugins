import { expect, test } from 'bun:test';
import { ChangedFormat, findSets, findSurplus, gamesNearSet, gamesWithCards, groupItems, readPage, view, type Levels } from '../frontend/inventory';
import { big, replies, type Entry } from './made_up';

const surplus = (entries: Entry[], levels: [number, Levels][] = [], size?: number) =>
	findSurplus(groupItems(replies(entries, size).map(readPage)).items, new Map(levels));

test('all but one copy is spare; single items are not listed', () => {
	expect(surplus([{ classid: '1', copies: 4 }, { classid: '2', copies: 1 }]).map((x) => [x.classid, x.count, x.spare])).toEqual([['1', 4, 3]]);
});
test('foil and normal cards are separate, with their own maximum level', () => {
	const cards = [{ classid: '1', copies: 2 }, { classid: '2', copies: 2, foil: true }];
	const spare = (normal: number, foil: number) => surplus(cards, [[10, { normal, foil }]]).map((x) => [x.foil, x.spare, x.level]);
	expect(spare(4, 0)).toEqual([[false, 1, 4], [true, 1, 0]]);
	expect(spare(5, 0)).toEqual([[false, 2, 5], [true, 1, 0]]);
	expect(spare(1, 1)).toEqual([[false, 1, 1], [true, 2, 1]]);
});
test('a single card is spare once the badge is finished, but only for that game', () => {
	const list = surplus([{ classid: '1', copies: 1 }, { classid: '2', copies: 1, appid: 11 }], [[10, { normal: 5, foil: 0 }], [11, { normal: 4, foil: 0 }]]);
	expect(list.map((x) => x.classid)).toEqual(['1']);
});
test('badges do not matter for backgrounds and emoticons, or when unread', () => {
	const levels: [number, Levels][] = [[10, { normal: 5, foil: 1 }]];
	expect(surplus([{ classid: '1', copies: 1, kind: 'background' }, { classid: '2', copies: 1, kind: 'emoticon' }], levels)).toEqual([]);
	const [unread] = surplus([{ classid: '1', copies: 3 }]);
	expect([unread.spare, 'level' in unread]).toEqual([2, false]);
});
test('booster packs are ignored', () => expect(surplus([{ classid: '1', copies: 9, kind: 'booster' }])).toEqual([]));
test('copies that cannot be traded are counted within one kind', () => {
	const [item] = surplus([{ classid: '1', copies: 2 }, { classid: '1', instanceid: '7', copies: 1, tradable: 0, marketable: 0 }]);
	expect([item.count, item.tradable, item.marketable]).toEqual([3, 2, 2]);
});
test('5,000 items over pages, with one item repeated on two pages', () => {
	const pages = replies(big());
	expect(pages.length).toBe(5);
	pages[1].assets.unshift(pages[0].assets.at(-1));
	const { items, read, unknown } = groupItems(pages.map(readPage));
	expect([items.length, read, unknown]).toEqual([1250, 5000, 0]);
	expect(gamesWithCards(items).length).toBeGreaterThan(10);
	const list = findSurplus(items, new Map());
	expect(list.every((x) => x.spare === 3)).toBe(true);
	const started = performance.now();
	view(list, 'all', 'game', 'item 9');
	expect(performance.now() - started).toBeLessThan(200);
});
const cards = (counts: number[], more: Partial<Entry> = {}): Entry[] => counts.map((copies, i) => ({ classid: `${more.foil ? 9 : 1}${i}`, copies, name: `Card ${i}`, ...more })).filter((x) => x.copies);
const list = (size: number) => Array.from({ length: size }, (_, i) => ({ title: `Card ${i}`, names: [`Card ${i}`] }));
const sets = (entries: Entry[], size: number, level?: Levels) => {
	const { items } = groupItems(replies(entries).map(readPage));
	const levels = new Map(level ? [[10, level]] : []);
	const found = findSets(items, levels, new Map([[10, list(size)]]));
	return { found, spare: findSurplus(items, levels, found).map((x) => x.spare), near: gamesNearSet(items, levels) };
};
test('sets: the scarcest card decides, and the cards for them are not spare', () => {
	const { found, spare } = sets(cards([2, 3, 2, 5, 2]), 5);
	expect(found.map((x) => [x.ready, x.have, x.size])).toEqual([[2, 5, 5]]);
	expect(spare).toEqual([1, 3]);
});
test('sets: never more than the badge has levels left; none for a finished badge', () => {
	expect(sets(cards([4, 4, 4, 4, 4]), 5, { normal: 3, foil: 0 }).found[0].ready).toBe(2);
	const done = sets(cards([4, 4, 4, 4, 4]), 5, { normal: 5, foil: 0 });
	expect([done.found, done.near, done.spare]).toEqual([[], [], [4, 4, 4, 4, 4]]);
	expect(sets(cards([3, 3, 3, 3, 3], { foil: true }), 5).found[0]).toMatchObject({ foil: true, ready: 1 });
});
test('sets: one short names the missing card; two short, or a list that does not fit, says nothing', () => {
	expect(sets(cards([1, 1, 0, 1, 1]), 5).found).toEqual([{ appid: 10, game: 'Game 10', foil: false, have: 4, size: 5, ready: 0, missing: 'Card 2' }]);
	expect(sets(cards([1, 1, 1, 1], { name: 'Other' }), 5).found[0].missing).toBeUndefined();
	expect(sets(cards([1, 1, 1, 1]), 6).found).toEqual([]);
	expect(sets(cards([1, 1, 1, 1, 1, 1]), 5).found).toEqual([]);
	expect(sets(cards([1, 1, 1]), 5).near).toEqual([]);
});
test('sets: foil and normal cards do not mix', () => {
	const { found } = sets([...cards([1, 1, 1, 0, 0]), ...cards([0, 0, 0, 1, 1], { foil: true })], 5);
	expect(found).toEqual([]);
});
test('names with (Trading Card) or (Foil) still match the list', () => {
	const entries = cards([1, 1, 1, 1], { foil: true }).map((x, i) => ({ ...x, name: `Card ${i} (${i % 2 ? 'Foil' : 'Foil Trading Card'})` }));
	expect(sets(entries, 5).found[0].missing).toBe('Card 4');
});
test('only copies the Market takes can be sold', () => {
	const [item] = surplus([{ classid: '1', copies: 2 }, { classid: '1', instanceid: '7', copies: 2, tradable: 0, marketable: 0 }]);
	expect([item.copies, item.sellable]).toEqual([['4', '1', '2'], ['1', '2']]);
	expect(item.hash).toBe('10-Item 1');
});
test('filter, sort and search', () => {
	const list = surplus([
		{ classid: '1', copies: 2, game: 'Zebra', name: 'Apple' },
		{ classid: '2', copies: 5, game: 'Mole', name: 'Pear', foil: true },
		{ classid: '3', copies: 3, game: 'Ant', name: 'Fig', kind: 'emoticon' },
	]);
	const ids = (...args: [any, any, string]) => view(list, ...args).map((x) => x.classid).join('');
	expect(ids('all', 'spare', '')).toBe('231');
	expect(ids('all', 'game', '')).toBe('321');
	expect([ids('card', 'game', ''), ids('foil', 'game', ''), ids('emoticon', 'game', ''), ids('background', 'game', '')]).toEqual(['1', '2', '3', '']);
	expect([ids('all', 'game', 'ZEB app'), ids('all', 'game', 'zeb pear')]).toEqual(['1', '']);
});
test('replies in an unknown form are refused, not guessed at', () => {
	const [good] = replies([{ classid: '1', copies: 2 }]);
	for (const bad of [null, 'text', 7, [], {}, { success: 1 }, { ...good, assets: 'x' }, { ...good, assets: [{}] }, { assets: [], total_inventory_count: 4 }])
		expect(() => readPage(bad)).toThrow(ChangedFormat);
	for (const change of [{ descriptions: undefined }, { descriptions: good.descriptions.map((d: any) => ({ ...d, tags: [] })) }])
		expect(() => groupItems([readPage({ ...good, ...change })])).toThrow(ChangedFormat);
	expect(readPage({ total_inventory_count: 0, success: 1 }).assets).toEqual([]);
});
test('a few items without details are counted', () => {
	const [page] = replies([{ classid: '1', copies: 2 }, { classid: '2', copies: 1 }]);
	page.descriptions.pop();
	expect(groupItems([readPage(page)]).unknown).toBe(1);
});
test('the copy that is hardest to pass on is kept; a finished badge keeps none', () => {
	const asset = (assetid: string, instanceid: string) => ({ assetid, classid: '1', instanceid, amount: 1 });
	const about = (instanceid: string, free: boolean) => ({ classid: '1', instanceid, name: 'A', icon: '', tradable: free, marketable: free, appid: 5, tags: [{ category: 'item_class', internal: 'item_class_2', name: '' }] });
	const { items } = groupItems([{ assets: [asset('11', '0'), asset('12', '7'), asset('13', '0')], descriptions: [about('0', true), about('7', false)], more: false, last: '', total: 3 }]);
	expect(findSurplus(items, new Map())[0].copies).toEqual(['11', '13']);
	expect(findSurplus(items, new Map([[5, { normal: 5, foil: 0 }]]))[0].copies).toEqual(['12', '11', '13']);
});
