import { parseNews, Post } from './news';
import { nowSeconds } from './steam';

const KEEP_MS = 60 * 60 * 1000;
const KEEP_FAILURE_MS = 60 * 1000;
const MAX_GAMES = 40;

const cache = new Map<number, { expires: number; posts: Promise<Post[]> }>();

export const clearNews = () => cache.clear();

/** A game's posts, asked for at most once an hour. Rejects when offline or the reply is damaged. */
export function getPosts(appId: number): Promise<Post[]> {
	const known = cache.get(appId);
	if (known && known.expires > Date.now()) return known.posts;

	const posts = (async () => parseNews(await backend.get_news(appId), appId, nowSeconds()))();
	const entry = { expires: Date.now() + KEEP_MS, posts };
	posts.catch(() => (entry.expires = Date.now() + KEEP_FAILURE_MS));
	cache.delete(appId);
	cache.set(appId, entry);
	if (cache.size > MAX_GAMES) cache.delete(cache.keys().next().value!);
	return posts;
}
