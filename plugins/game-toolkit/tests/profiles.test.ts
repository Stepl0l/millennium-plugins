import { beforeEach, expect, test } from 'bun:test';

const g = globalThis as any;
g.window = g;
// Run the plugin's 4-second waits 40 times faster; the fake Steam below answers in under a millisecond.
const realTimeout = g.setTimeout;
g.setTimeout = (work: any, ms = 0) => realTimeout(work, ms / 40);
let options: string, stored: any[], writes: string[], saveOk: boolean, silent: boolean, stuck: boolean, open: number;
let listeners: Set<(d: any) => void>;
g.SteamClient = {
	Apps: {
		RegisterForAppDetails: (_id: number, cb: any) => {
			open++;
			listeners.add(cb);
			if (!silent) cb({ strLaunchOptions: options }); // answers before returning, the awkward case
			return { unregister: () => listeners.delete(cb) && open-- };
		},
		SetAppLaunchOptions: (_id: number, value: string) => {
			writes.push(value);
			if (!stuck) setTimeout(() => ((options = value), listeners.forEach((cb) => cb({ strLaunchOptions: value }))), 5);
		},
	},
};
g.backend = {
	get_launch_profiles: async () => JSON.stringify({ code: 'ok', profiles: stored.length ? stored : undefined }),
	set_launch_profiles: async (_id: number, text: string) => (saveOk ? ((stored = JSON.parse(text)), { code: 'ok' }) : { code: 'failed' }),
};
const { switchTo, problemWith } = await import('../frontend/profiles');

beforeEach(() => {
	[options, stored, writes, saveOk, silent, stuck, open] = ['', [], [], true, false, false, 0];
	listeners = new Set();
});

test('switches and waits for Steam to confirm', async () => {
	expect(await switchTo(1, '-dx11')).toEqual({ outcome: 'ok', kept: undefined });
	expect([options, open]).toEqual(['-dx11', 0]);
});
test('keeps options that were never saved, without clashing names', async () => {
	options = '-mine';
	stored = [{ name: 'my options', options: '-x' }];
	expect(await switchTo(1, '')).toEqual({ outcome: 'ok', kept: 'My options 2' });
	expect(stored[1]).toEqual({ name: 'My options 2', options: '-mine' });
	expect(options).toBe('');
});
test('does not save the same options twice', async () => {
	options = '-x ';
	stored = [{ name: 'X', options: '-x' }];
	expect((await switchTo(1, '-y')).kept).toBeUndefined();
	expect(stored.length).toBe(1);
});
test('changes nothing if current options cannot be saved or read', async () => {
	options = '-mine';
	saveOk = false;
	expect((await switchTo(1, '-y')).outcome).toBe('unsaved');
	silent = true;
	expect((await switchTo(1, '-y')).outcome).toBe('unread');
	expect(writes).toEqual([]);
});
test('says so when Steam does not confirm', async () => {
	stuck = true;
	expect((await switchTo(1, '-y')).outcome).toBe('unconfirmed');
	expect(open).toBe(0);
});
test('selecting what is already active writes nothing', async () => {
	options = '-x';
	expect((await switchTo(1, '-x')).outcome).toBe('ok');
	expect(writes).toEqual([]);
});
test('spots missing and repeated names', () => {
	expect(problemWith([{ name: 'A', options: '' }, { name: 'B', options: '' }])).toBeUndefined();
	expect(problemWith([{ name: ' ', options: '-x' }])).toContain('name');
	expect(problemWith([{ name: 'A', options: '' }, { name: 'a ', options: '' }])).toContain('Two');
});
