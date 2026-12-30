import { expect, test } from 'bun:test';
import { countText, findMissed, visitAfterViewing, visitAtLaunch, worthChecking } from '../frontend/missed';
import type { Post } from '../frontend/news';

const DAY = 86400;
const WEEK = 7 * DAY;
const NOW = 1000 * DAY;
const ago = (days: number) => NOW - days * DAY;
const post = (days: number, update = true): Post => ({ id: String(days), title: 't', date: ago(days), excerpt: '', update });
const posts = [post(1), post(5), post(10, false), post(20), post(40)];
const ids = (list?: Post[]) => list?.map((item) => item.id);

test('counts updates since the game was last played', () => {
	const missed = findMissed(posts, {}, ago(30), NOW, WEEK)!;
	expect(ids(missed.updates)).toEqual(['1', '5', '20']);
	expect(ids(missed.others)).toEqual(['10']);
	expect(missed).toMatchObject({ since: ago(30), more: false });
	expect(countText(missed)).toBe('3 updates');
});

test('shows nothing when never played, played recently, or nothing was missed', () => {
	expect(findMissed(posts, {}, 0, NOW, WEEK)).toBeUndefined();
	expect(findMissed(posts, {}, ago(6), NOW, WEEK)).toBeUndefined();
	expect(findMissed([post(40)], {}, ago(30), NOW, WEEK)).toBeUndefined();
	expect(findMissed([], {}, ago(30), NOW, WEEK)).toBeUndefined();
	expect(worthChecking({}, 0, NOW, WEEK)).toBe(false);
	expect(worthChecking({}, 0, NOW, 0)).toBe(false);
	expect(worthChecking({}, ago(6), NOW, WEEK)).toBe(false);
	expect(worthChecking({}, ago(7), NOW, WEEK)).toBe(true);
});

test('sales alone are not updates, unless the developer never marks updates', () => {
	expect(findMissed([post(10, false), post(40)], {}, ago(30), NOW, WEEK)).toBeUndefined();
	const missed = findMissed([post(10, false), post(40, false)], {}, ago(30), NOW, WEEK)!;
	expect(countText(missed)).toBe('1 post');
});

test('the list survives launching the game, and leaves out what came after', () => {
	const visit = visitAtLaunch({}, ago(30), ago(3), WEEK);
	expect(visit).toEqual({ since: ago(30), until: ago(3) });
	const missed = findMissed(posts, visit, ago(0), NOW, WEEK)!;
	expect(ids(missed.updates)).toEqual(['5', '20']);
	expect(missed.since).toBe(ago(30));
	// Played daily since: still offered, unchanged.
	expect(visitAtLaunch(visit, ago(1), NOW, WEEK)).toBe(visit);
});

test('a second long break extends the list', () => {
	const visit = visitAtLaunch({ since: ago(60), until: ago(30) }, ago(29), ago(2), WEEK);
	expect(visit).toEqual({ since: ago(60), until: ago(2) });
	expect(ids(findMissed(posts, visit, NOW, NOW, WEEK)!.updates)).toEqual(['5', '20', '40']);
});

test('viewing clears the list until something new is posted', () => {
	const visit = visitAfterViewing({ since: ago(30), until: NOW }, findMissed(posts, {}, ago(30), NOW, WEEK)!);
	expect(visit).toEqual({ seen: ago(1) });
	expect(findMissed(posts, visit, ago(30), NOW, WEEK)).toBeUndefined();
	const later = findMissed([{ ...post(0), id: 'new' }, ...posts], visit, ago(30), NOW, WEEK)!;
	expect(ids(later.updates)).toEqual(['new']);
	expect(visitAtLaunch(visit, ago(30), NOW, WEEK)).toEqual({ seen: ago(1), since: ago(30), until: NOW });
});

test('never played before means nothing to remember at launch', () => {
	expect(visitAtLaunch({}, 0, NOW, WEEK)).toEqual({});
});

test('says so when Steam sent only the newest of many posts', () => {
	const many = Array.from({ length: 100 }, (_, n) => ({ ...post(n / 10), id: String(n) }));
	const missed = findMissed(many, {}, ago(300), NOW, WEEK)!;
	expect(missed.more).toBe(true);
	expect(countText(missed)).toBe('100+ updates');
	expect(findMissed(many, {}, ago(8), NOW, WEEK)!.more).toBe(false);
});
