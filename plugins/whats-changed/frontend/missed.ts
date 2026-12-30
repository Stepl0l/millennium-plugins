// Decides which posts the user missed. Times are in seconds.
import type { Post } from './news';

/** What is remembered about one game between sessions. */
export interface Visit {
	/** Last played before the session that ended a long break, kept until the updates are viewed. */
	since?: number;
	/** When that session started. */
	until?: number;
	/** Newest post the user has already been shown. */
	seen?: number;
}

export interface Missed {
	/** The last played time the posts are counted from. */
	since: number;
	updates: Post[];
	others: Post[];
	/** Steam only sends the newest posts, and older missed ones exist. */
	more: boolean;
}

/** Steam's news service is asked for this many posts. Must match backend/main.lua. */
export const POST_LIMIT = 100;

/** A last played time this recent was probably set by the game that is starting now. */
const JUST_MOVED = 120;

export const movedJustNow = (played: number, now: number) => now - played <= JUST_MOVED;

const wasAway = (played: number, now: number, minimum: number) => played > 0 && now - played >= minimum;

/** False when nothing could be shown, so there is no reason to ask for news. */
export function worthChecking(visit: Visit, played: number, now: number, minimum: number): boolean {
	return !!visit.since || wasAway(played, now, minimum);
}

/** What to remember when a game starts. `before` is when it was last played before now. */
export function visitAtLaunch(visit: Visit, before: number, now: number, minimum: number): Visit {
	if (!wasAway(before, now, minimum)) return visit;
	return { ...visit, since: visit.since ?? before, until: now };
}

export function visitAfterViewing(visit: Visit, missed: Missed): Visit {
	const newest = [...missed.updates, ...missed.others].reduce((latest, post) => Math.max(latest, post.date), visit.seen ?? 0);
	return { seen: newest };
}

/** The posts to offer, or undefined when there is nothing worth showing. */
export function findMissed(posts: Post[], visit: Visit, played: number, now: number, minimum: number): Missed | undefined {
	const away = wasAway(played, now, minimum);
	const duringBreak = (date: number) => visit.since !== undefined && date > visit.since && date <= (visit.until ?? now);
	const missed = posts.filter((post) => post.date > (visit.seen ?? 0) && (duringBreak(post.date) || (away && post.date > played)));
	const updates = missed.filter((post) => post.update);
	const others = missed.filter((post) => !post.update);

	// Sales and merchandise alone are not updates. But some developers never mark their
	// updates, and then every post is offered, called a post.
	const marksUpdates = posts.some((post) => post.update);
	if (!updates.length && (marksUpdates || !others.length)) return undefined;

	const since = visit.since ?? played;
	const oldest = posts[posts.length - 1].date;
	return { since, updates, others, more: posts.length >= POST_LIMIT && oldest > Math.max(since, visit.seen ?? 0) };
}

const count = (n: number, more: boolean, word: string) => `${n}${more ? '+' : ''} ${n === 1 && !more ? word : `${word}s`}`;

export function countText({ updates, others, more }: Missed): string {
	return updates.length ? count(updates.length, more, 'update') : count(others.length, more, 'post');
}
