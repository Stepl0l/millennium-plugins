import { beforeEach, expect, test } from 'bun:test';
import { amount, countValue, money, priceSpares, sumSpares, Trouble, type Account, type SparePrices, type Value, type Wanted } from '../webview/value';

const g = globalThis as any;
const realTimeout = setTimeout;
let waits: number[] = [], asked: string[] = [], answer: (url: string) => any;
const store = new Map<string, string>();
const account: Account = { places: [{ appid: 753, contextid: '6', name: 'Steam' }, { appid: 5, contextid: '2', name: 'Paper Boats' }], currency: 3, country: 'DE' };
const item = (classid: string, appid: number, hash: string, marketable = 1) => ({ classid, instanceid: '0', appid, market_hash_name: hash, marketable });
const asset = (assetid: string, classid: string, amount = '1') => ({ assetid, classid, instanceid: '0', amount });
const pages: any = {
	'/753/6': { success: 1, assets: [asset('1', '1'), asset('2', '1'), asset('3', '2')], descriptions: [item('1', 753, '10-A & B'), item('2', 753, 'free', 0)], more_items: 1, last_assetid: '3' },
	'/753/6&3': { success: 1, assets: [asset('3', '2'), asset('4', '3', '5')], descriptions: [item('2', 753, 'free', 0), item('3', 753, '753-Gems')] },
	'/5/2': { success: 1, assets: [asset('9', '9')], descriptions: [item('9', 5, 'Sail')] },
};
const prices: any = { '10-A & B': '0,03€', '753-Gems': '0,50€', Sail: '1.200,--€' };
const normal = (url: string) => {
	const u = new URL(url, 'https://x');
	const place = u.pathname.match(/^\/inventory\/1(\/.*)/)?.[1];
	if (place) return pages[place + (u.searchParams.has('start_assetid') ? `&${u.searchParams.get('start_assetid')}` : '')];
	return { success: true, lowest_price: prices[u.searchParams.get('market_hash_name')!] };
};
beforeEach(() => {
	[waits, asked, answer] = [[], [], normal];
	store.clear();
	g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
	g.setTimeout = (work: any, ms = 0) => (waits.push(ms), realTimeout(work, 0));
	g.fetch = async (url: string) => {
		asked.push(url);
		const body = answer(url);
		return typeof body === 'number' ? new Response('null', { status: body }) : new Response(JSON.stringify(body));
	};
});
const count = (signal = new AbortController().signal, show: (t: string, v?: Value) => void = () => {}) => countValue('1', account, signal, show);

test('money is read in the styles Steam uses', () => {
	for (const [text, value] of [['$0.03', 0.03], ['$1,234.50', 1234.5], ['1.234,50€', 1234.5], ['12,--€', 12], ['¥ 1,200', 1200], ['12,5 pуб.', 12.5], ['S/.0.10', 0.1], ['R$ 1.234', 1234], ['CHF 1\'000.20', 1000.2], ['1 234,56 kr', 1234.56]] as const)
		expect([text, amount(text)]).toEqual([text, value]);
	expect(amount('')).toBeUndefined();
	expect([money(3.5, '$0.03'), money(1200, '¥ 1,200'), money(2, '12,--€')].map((x) => x.replace(',', '.'))).toEqual(['$3.50', '¥ 1.200', '2.00€']);
});
test('adds up every inventory; repeats, stacks and unsellable items are right', async () => {
	const value = await count();
	expect(value).toEqual({ places: [{ name: 'Paper Boats', total: 1200 }, { name: 'Steam', total: 2.56 }], total: 1202.56, priced: 8, sellable: 8, unsellable: 1, left: 0, sample: '0,50€' });
	const price = asked.filter((x) => x.includes('priceoverview'));
	expect([price.length, waits.filter((x) => x === 3100).length]).toEqual([3, 3]);
	expect(price[1]).toBe('/market/priceoverview/?country=DE&currency=3&appid=753&market_hash_name=10-A+%26+B');
});
test('prices are kept, so the next count asks for none; a day later it does', async () => {
	await count();
	asked = [];
	await count();
	expect(asked.filter((x) => x.includes('priceoverview'))).toEqual([]);
	const old = JSON.parse(store.get('surplus-finder.prices.3')!);
	old['5/Sail'][1] -= 25 * 3600_000;
	store.set('surplus-finder.prices.3', JSON.stringify(old));
	await count();
	expect(asked.filter((x) => x.includes('priceoverview')).length).toBe(1);
});
test('no listing counts as nothing; an unusable answer stays open', async () => {
	answer = (url) => (url.includes('Gems') ? { success: true } : url.includes('Sail') ? 500 : normal(url));
	const value = await count();
	expect([value.total, value.priced, value.left]).toEqual([0.06, 2, 1]);
});
test('Steam asking to slow down: waits, then gives up and keeps what it has', async () => {
	let refuse = 1;
	answer = (url) => (url.includes('priceoverview') && refuse-- > 0 ? 429 : normal(url));
	expect((await count()).left).toBe(0);
	expect(waits.filter((x) => x === 60_000).length).toBe(1);
	store.clear();
	answer = (url) => (url.includes('Sail') ? 429 : normal(url));
	let last: Value | undefined;
	await expect(count(undefined, (_, value) => (last = value ?? last))).rejects.toThrow(Trouble);
	expect([last!.priced, last!.left]).toEqual([7, 1]);
	answer = normal;
	asked = [];
	await count();
	expect(asked.filter((x) => x.includes('priceoverview')).length).toBe(1);
});
test('an inventory Steam does not send is an error, not a zero', async () => {
	answer = (url) => (url.includes('/5/2') ? null : normal(url));
	await expect(count()).rejects.toThrow(/Paper Boats/);
});
test('damaged or full storage does not matter; stopping is quick', async () => {
	store.set('surplus-finder.prices.3', '{"a":');
	g.localStorage.setItem = () => { throw new Error('quota'); };
	expect((await count()).total).toBe(1202.56);
	const stop = new AbortController();
	await expect(count(stop.signal, (text) => /prices: 2/.test(text) && stop.abort())).rejects.toThrow();
	expect(asked.length).toBeLessThan(13);
});
const spares: Wanted[] = [{ appid: 753, hash: '10-A & B', count: 2 }, { appid: 753, hash: '753-Gems', count: 5 }];
const priced = (list = spares, signal = new AbortController().signal, show: (t: string, p: SparePrices) => void = () => {}) => priceSpares(account, list, signal, show);
test('spares: only their prices are asked for, and only sellable copies count', async () => {
	const prices = await priced();
	expect(prices).toEqual({ each: { '10-A & B': 0.03, '753-Gems': 0.5 }, sample: '0,50€' });
	expect(sumSpares(spares, prices)).toEqual({ total: 2.56, priced: 7, sellable: 7, left: 0 });
	expect([asked.length, asked.every((url) => url.startsWith('/market/priceoverview/'))]).toEqual([2, true]);
});
test('spares: prices are shared with the inventory count, both ways', async () => {
	await priced();
	asked = [];
	await count();
	expect(asked.filter((x) => x.includes('priceoverview')).length).toBe(1); // Only Sail.
	asked = [];
	await priced();
	expect(asked).toEqual([]);
});
test('spares: stopping keeps what was found; nobody selling is not the same as no answer', async () => {
	const stop = new AbortController();
	let last: SparePrices | undefined;
	await expect(priced(spares, stop.signal, (text, now) => ((last = now), /prices: 2/.test(text) && stop.abort()))).rejects.toThrow();
	expect(sumSpares(spares, last!)).toEqual({ total: 2.5, priced: 5, sellable: 7, left: 1 });
	store.clear();
	answer = () => ({ success: true });
	const rest = await priced();
	expect([rest.each['10-A & B'], sumSpares(spares, rest).left]).toEqual([0, 0]);
	expect(sumSpares([...spares, { appid: 753, hash: 'new', count: 1 }], rest).left).toBe(1);
});
