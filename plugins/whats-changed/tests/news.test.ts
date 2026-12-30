import { expect, test } from 'bun:test';
import { parseNews, plainText, postLink } from '../frontend/news';

const NOW = 1798000000;
const item = (over: object = {}) => ({ gid: '1', title: 'Hello', contents: 'Text', date: NOW - 100, feedname: 'steam_community_announcements', appid: 7, ...over });
const parse = (...items: unknown[]) => parseNews(JSON.stringify({ appnews: { appid: 7, newsitems: items } }), 7, NOW);
const isUpdate = (title: string, tags?: unknown) => parse(item({ title, tags }))[0].update;

test('posts are checked and sorted newest first', () => {
	const posts = parse(item({ gid: '1', date: 100 }), item({ gid: '2', date: 300 }), item({ gid: '3', date: 200 }), item({ gid: '2', date: 300 }));
	expect(posts.map((post) => post.id)).toEqual(['2', '3', '1']);
});

test('press articles, other games and damaged items are left out', () => {
	expect(
		parse(
			null,
			5,
			{},
			item({ feedname: 'PC Gamer' }),
			item({ appid: 8 }),
			item({ gid: '1/../../x' }),
			item({ gid: 12 }),
			item({ date: 'soon' }),
			item({ date: 0 }),
			item({ date: NOW + 9e6 }),
		),
	).toEqual([]);
	expect(parse(item({ title: null, contents: 5, tags: 'patchnotes' }))[0]).toMatchObject({ title: 'Untitled post', excerpt: '', update: false });
});

test('a damaged or failed reply is an error, not "no updates"', () => {
	for (const reply of ['', '{"appnews":', '[]', 'null', '{}', '{"appnews":{"newsitems":{}}}', '{"status":"error"}', '<html>', undefined]) {
		expect(() => parseNews(reply, 7, NOW)).toThrow();
	}
	expect(parseNews('{"status":"none"}', 7, NOW)).toEqual([]);
	expect(parseNews({ appnews: { newsitems: [item()] } }, 7, NOW)).toHaveLength(1);
});

test('updates are told apart from other news', () => {
	expect(isUpdate('Anything', ['mod_reviewed', 'patchnotes'])).toBe(true);
	for (const title of ['Team Fortress 2 Update Released', 'Hotfix #36 Now Live!', '1.6.14 is here', '7.42a Gameplay Patch', 'Version 3', 'v2 is out', 'Release Notes for May']) {
		expect([title, isUpdate(title)]).toEqual([title, true]);
	}
	for (const title of ['Stardew Valley 10-year Anniversary', 'Holiday Sale', 'Merch spotlight: 50.5% off', 'Dispatch from the team', 'Get the bundle']) {
		expect([title, isUpdate(title)]).toEqual([title, false]);
	}
});

test("Steam's formatting becomes plain text", () => {
	const text = (raw: string) => plainText(raw, 240);
	expect(text('[p][/p][p]\\[ MAPS ][/p][list][*][p]Fixed A[/p][/*][*][p]Fixed B[/p][/*][/list]')).toBe('[ MAPS ] • Fixed A • Fixed B');
	expect(text('[img]{STEAM_CLAN_LOC_IMAGE}/33/a.jpg[/img]\n[h2]Big[/h2] [url="https://x.example/a b"]news[/url]')).toBe('Big news');
	expect(text('[carousel][img src="{STEAM_CLAN_IMAGE}/1/a.png"][/img][/carousel]Hi [b]there[/b], see https://evil.example/x now')).toBe('Hi there, see now');
	expect(text('[Fixed] ammo <3 [Karlach]')).toBe('[Fixed] ammo <3 [Karlach]');
	expect(text('Fish &amp; chips &#39;now&#39; &bogus; &#0;&#9999999;')).toBe("Fish & chips 'now' &bogus;");
	expect(text('a\u202Eb\u0000c')).toBe('abc');
	expect(text('<b>Old</b><br>post')).toBe('Old post');
});

test('long text is cut at a word, and never inside an emoji', () => {
	const cut = plainText('word '.repeat(5000), 50);
	expect(cut.length).toBeLessThanOrEqual(51);
	expect(cut).toEndWith('word…');
	expect(plainText('😀'.repeat(300), 51)).toBe('😀'.repeat(25) + '…');
	expect(plainText('x'.repeat(3990) + '[img src="https://a.example/b.png"][/img]', 5000)).toBe('x'.repeat(3990));
});

test('hostile text is handled quickly', () => {
	const start = performance.now();
	for (const piece of ['[img', '[img]', '<a', '[url=', '&#', '• ', 'https://', '[']) plainText(piece.repeat(100000), 240);
	expect(performance.now() - start).toBeLessThan(1000);
});

test('the link is built from the ids, never taken from the reply', () => {
	const [post] = parse(item({ gid: '42', url: 'https://evil.example/' }));
	expect(postLink(7, post)).toBe('https://store.steampowered.com/news/app/7/view/42');
});
