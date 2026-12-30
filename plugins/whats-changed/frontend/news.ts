// Turns Steam's news reply into plain, checked values. Nothing in it is trusted.

export interface Post {
	id: string;
	title: string;
	date: number;
	excerpt: string;
	/** Patch notes, or a post that calls itself an update. */
	update: boolean;
}

const FEED = 'steam_community_announcements';
const DAY = 86400;
const RAW_LIMIT = 4000;
const EXCERPT_LENGTH = 240;
const TITLE_LENGTH = 160;

/** Not every developer tags patch notes, so the title counts too. */
const UPDATE_TITLE = /\b(updated?|updates|patch(es|ed)?|hot-?fix(es)?|bug-?fix(es)?|change-?log|release notes|version|v\d+(\.\d+)*|\d+\.\d+\.\d+\w*)\b/i;

// Only Steam's own formatting tags: a game's post can hold ordinary text like [Fixed].
const INLINE_TAGS = /\[\/?(b|i|u|strike|spoiler|url|c|color|noparse|dynamiclink)(=[^\]]*|\s[^\]]*)?\]/gi;
const BLOCK_TAGS = /\[\/?(p|h[1-6]|list|olist|table|tr|td|th|quote|code|hr|expand|carousel|img|video|previewyoutube)(=[^\]]*|\s[^\]]*)?\]/gi;
const MEDIA = /\[(img|video|previewyoutube)\b[^\]]*\][^[]*\[\/\1\]/gi;
// Characters that draw nothing or reorder the text around them.
const INVISIBLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(text: string): string {
	return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,4}));/gi, (whole, decimal, hex, name) => {
		if (name) return ENTITIES[name.toLowerCase()] ?? whole;
		const code = decimal ? Number(decimal) : parseInt(hex, 16);
		return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
	});
}

function shorten(text: string, length: number): string {
	if (text.length <= length) return text;
	const cut = text.slice(0, length);
	const space = cut.lastIndexOf(' ');
	// Languages without spaces are cut anywhere, but never through the middle of an emoji.
	const end = space > length * 0.7 ? cut.slice(0, space) : cut.replace(/[\ud800-\udbff]$/, '');
	return `${end.replace(/[\s,.;:•-]+$/, '')}…`;
}

/** Plain text without Steam's or HTML formatting, pictures or bare links. Shown as text, never as HTML. */
export function plainText(raw: unknown, length: number): string {
	if (typeof raw !== 'string') return '';
	let text = raw.slice(0, RAW_LIMIT);
	if (raw.length > RAW_LIMIT) text = text.replace(/\[[^\]]*$/, '');
	text = text
		.replace(MEDIA, ' ')
		.replace(INLINE_TAGS, '')
		.replace(/\[\*\]/g, ' • ')
		.replace(/\[\/\*\]/g, ' ')
		.replace(BLOCK_TAGS, ' ')
		.replace(/<\/?[a-z][^<>]*>/gi, ' ')
		.replace(/(https?:\/\/|\{STEAM_CLAN\w*\})[^\s[\]]*/gi, ' ')
		.replace(/\\([[\]\\])/g, '$1');
	text = decodeEntities(text).replace(INVISIBLE, '').replace(/\s+/g, ' ').replace(/(• )+/g, '• ').trim();
	return shorten(text.replace(/^• /, ''), length);
}

/** The post's own page. Built here, so a link inside the reply is never used. */
export function postLink(appId: number, post: Post): string {
	return `https://store.steampowered.com/news/app/${appId}/view/${post.id}`;
}

/** The developer's posts, newest first. Throws if the reply is not one Steam sends. */
export function parseNews(reply: unknown, appId: number, now: number): Post[] {
	const data: any = typeof reply === 'string' ? JSON.parse(reply) : reply;
	if (data?.status === 'none') return [];
	if (data?.status) throw new Error('the news service could not be reached');
	const items = data?.appnews?.newsitems;
	if (!Array.isArray(items)) throw new Error('the news reply could not be read');

	const posts = new Map<string, Post>();
	for (const item of items) {
		if (item?.feedname !== FEED || typeof item.gid !== 'string' || !/^\d{1,20}$/.test(item.gid)) continue;
		if (item.appid !== undefined && item.appid !== appId) continue;
		if (!Number.isInteger(item.date) || item.date <= 0 || item.date > now + DAY) continue;
		const title = plainText(item.title, TITLE_LENGTH);
		const tagged = Array.isArray(item.tags) && item.tags.includes('patchnotes');
		posts.set(item.gid, {
			id: item.gid,
			title: title || 'Untitled post',
			date: item.date,
			excerpt: plainText(item.contents, EXCERPT_LENGTH),
			update: tagged || UPDATE_TITLE.test(title),
		});
	}
	return [...posts.values()].sort((a, b) => b.date - a.date);
}
