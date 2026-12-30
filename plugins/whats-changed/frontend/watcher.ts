// Follows which game's page is open and offers its missed updates there.
import { getPosts } from './feed';
import { placeItem, removeItem } from './item';
import { findMissed, Missed, movedJustNow, visitAfterViewing, visitAtLaunch, worthChecking } from './missed';
import { allLastPlayed, currentAppId, lastPlayed, nowSeconds, onGameStarted } from './steam';
import { enabled, minimumAway, readVisit, writeVisit } from './store';

const TICK_MS = 500;
/** Wait until the user stops on a page, so scrolling through games asks for nothing. */
const SETTLE_MS = 1000;
const RECHECK_MS = 60 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;
const REMEMBER_MS = 10 * 60 * 1000;

/** Opens the list. Returns whether it opened, which is when the updates count as viewed. */
export type Open = (appId: number, missed: Missed, target: HTMLElement) => boolean;

interface Page {
	appId: number;
	checkAt: number;
	missed?: Missed;
}

let page: Page | undefined;

/** Looks at the open page again, after a setting changed. */
export function recheck(): void {
	removeItem();
	page = undefined;
}

export function watchGames(open: Open): () => void {
	const played = new Map<number, number>();
	let rememberAt = 0;

	// Steam moves a game's last played time around the moment it starts, so keep the earlier ones.
	const remember = () => {
		const now = nowSeconds();
		const all = allLastPlayed();
		for (const [appId, time] of all) if (!movedJustNow(time, now)) played.set(appId, time);
		if (all.length) rememberAt = Date.now() + REMEMBER_MS;
	};

	const check = async (current: Page) => {
		const { appId } = current;
		current.checkAt = Date.now() + RECHECK_MS;
		if (!worthChecking(readVisit(appId), lastPlayed(appId), nowSeconds(), minimumAway())) {
			current.missed = undefined;
			return removeItem();
		}
		try {
			const posts = await getPosts(appId);
			if (page !== current) return;
			current.missed = findMissed(posts, readVisit(appId), lastPlayed(appId), nowSeconds(), minimumAway());
			// The count may have changed; the next tick draws it again.
			removeItem();
		} catch (error) {
			// Nothing is shown when it is unknown whether there were updates.
			current.checkAt = Date.now() + RETRY_MS;
			console.warn('[What Changed] Could not check for updates:', String(error));
		}
	};

	const tick = () => {
		if (Date.now() >= rememberAt) remember();
		const appId = enabled.get() ? currentAppId() : null;
		if (appId !== (page?.appId ?? null)) {
			removeItem();
			page = appId ? { appId, checkAt: Date.now() + SETTLE_MS } : undefined;
		}
		if (!page) return;
		const current = page;
		if (Date.now() >= current.checkAt) check(current);
		if (!current.missed) return;
		const missed = current.missed;
		placeItem(missed, (target) => {
			// The item stays until the user leaves the page, in case the list was closed by accident.
			if (open(current.appId, missed, target)) writeVisit(current.appId, visitAfterViewing(readVisit(current.appId), missed));
		});
	};

	const stopSessions = onGameStarted((appId) => {
		const now = nowSeconds();
		const time = lastPlayed(appId);
		const before = movedJustNow(time, now) ? (played.get(appId) ?? time) : time;
		const visit = readVisit(appId);
		const next = visitAtLaunch(visit, before, now, minimumAway());
		if (next !== visit) writeVisit(appId, next);
	});

	const timer = setInterval(tick, TICK_MS);
	tick();
	return () => {
		clearInterval(timer);
		stopSessions();
		recheck();
	};
}
