import { beforeEach, expect, test } from 'bun:test';
import saved from './store_replies.json';

const g = globalThis as any;
g.window = g;
const realTimeout = g.setTimeout;
g.setTimeout = (work: any, ms = 0) => realTimeout(work, ms / 1000);
const store = new Map<string, string>();
g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
g.App = { cm: { m_strIPCountry: 'US' } };

let calls: { ids: number[]; country: string }[];
let answer: (id: number, country: string) => any;
let failOn: number;
let reply: string;
g.backend = {
	get_store_items: async (ids: string, country: string) => {
		const list = ids.split(',').map(Number);
		calls.push({ ids: list, country });
		if (calls.length === failOn) return reply;
		return JSON.stringify({ response: { store_items: list.map((id) => answer(id, country)).filter(Boolean) } });
	},
};
const known = (id: number) => saved.US.find((item) => item.id === id);
const SOLD = known(620), GONE = known(50300);
const checker = await import('../frontend/checker');
const games = (...ids: number[]) => ids.map((id) => ({ id, memory: { reviewed: false, released: false } }));
const many = (n: number) => games(...Array.from({ length: n }, (_, i) => i + 1));

beforeEach(() => {
	calls = [];
	failOn = 0;
	reply = '{"error":"offline"}';
	answer = (id) => ({ ...(known(id) ?? SOLD), id });
	checker.cancel();
	store.clear();
	// Switching country drops results held in memory.
	checker.setCountry('FR');
	checker.setCountry('US');
	calls = [];
});

test('nothing is sent until asked', () => {
	checker.load();
	expect(calls.length).toBe(0);
	expect(checker.statusOf(620)).toBe('not-checked');
});
test('checks in batches of 100 and only sells short after a second country', async () => {
	await checker.check(games(50300, 620, ...Array.from({ length: 200 }, (_, i) => i + 1000000)));
	expect(calls.map((c) => [c.ids.length, c.country])).toEqual([[100, 'US'], [1, 'GB'], [100, 'US'], [2, 'US']]);
	expect([checker.statusOf(50300), checker.statusOf(620)]).toEqual(['removed', 'sold']);
	expect(checker.getState()).toMatchObject({ running: false, done: 202, total: 202, message: 'Done.' });
});
test('sold in another country means region, not removed', async () => {
	answer = (id, country) => ({ ...(country === 'US' ? GONE : SOLD), id });
	await checker.check(games(5));
	expect(checker.statusOf(5)).toBe('region');
});
test('only stale entries are asked again', async () => {
	await checker.check(many(3));
	calls = [];
	await checker.check(many(3));
	expect(calls.length).toBe(0);
	expect(checker.getState().message).toContain('last 30 days');
	checker.getState().results[2].at -= 31 * 86400;
	await checker.check(many(4));
	expect(calls.map((c) => c.ids)).toEqual([[2, 4]]);
});
test.each(['{"error":"offline"}', '', '<html>', '{"response":{}}'])('a failed answer (%s) keeps earlier results and carries on', async (text) => {
	failOn = 2;
	reply = text;
	await checker.check(many(150));
	expect(checker.getState().running).toBe(false);
	expect(checker.getState().message).toMatch(/kept|carry on/);
	expect([checker.statusOf(100), checker.statusOf(101)]).toEqual(['sold', 'not-checked']);
	calls = [];
	await checker.check(many(150));
	expect(calls[0].ids[0]).toBe(101);
});
test('a failed second look saves nothing it could not confirm', async () => {
	failOn = 2;
	await checker.check(games(50300));
	expect(checker.statusOf(50300)).toBe('not-checked');
});
test('games Steam leaves out stay unchecked', async () => {
	answer = (id) => (id === 2 ? undefined : { ...SOLD, id });
	await checker.check(many(3));
	expect(checker.statusOf(2)).toBe('not-checked');
	expect(checker.getState().message).toContain('no answer for 1');
});
test('cancel stops, and a new check is not disturbed by the old one', async () => {
	const first = checker.check(many(500));
	checker.cancel();
	const second = checker.check(many(150));
	await Promise.all([first, second]);
	expect(calls.filter((c) => c.country === 'US').length).toBe(3);
	expect(checker.getState()).toMatchObject({ running: false, message: 'Done.', done: 150 });
});
test('saved results load again; damaged or foreign ones do not', async () => {
	await checker.check(games(50300));
	const text = store.get('delisted-shelf-results')!;
	checker.setCountry('FR');
	expect(checker.statusOf(50300)).toBe('not-checked');
	checker.setCountry('US');
	expect(checker.statusOf(50300)).toBe('removed');
	store.set('delisted-shelf-results', text.slice(0, 20));
	checker.setCountry('FR');
	checker.setCountry('US');
	expect(checker.statusOf(50300)).toBe('not-checked');
});
