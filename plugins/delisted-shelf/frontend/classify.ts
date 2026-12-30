// Decides what Steam's store reply says about one game. No Steam or browser access here, so it can be tested on saved replies.

export type Status =
	| 'removed' // Was on the store; now hidden and not sold
	| 'cannot-buy' // Not sold right now, and that is all that is known
	| 'free-hidden' // Free, but hidden from the store's lists
	| 'region' // Not sold in this country, but may be elsewhere
	| 'unsure' // No store page, and nothing shows there ever was one
	| 'sold' // Can be bought or is free, alone or in a pack
	| 'excluded'; // Never sold alone, or not out yet

export type Reason = 'hidden' | 'extras' | 'listed' | 'moved' | 'gone-reviews' | 'gone-date' | 'gone' | 'blocked' | 'elsewhere' | '';

export interface Verdict {
	status: Status;
	reason: Reason;
	/** The publisher's own words from the store page, when they explain it. */
	note?: string;
}

/** What the Steam client itself remembers about a game, which survives the store page. */
export interface Memory {
	reviewed: boolean;
	released: boolean;
}

/** The parts of a store item used here. "unvailable" is Steam's own spelling. */
export interface StoreItem {
	id: number;
	success: number;
	type?: number;
	unlisted?: boolean;
	is_free?: boolean;
	is_coming_soon?: boolean;
	unvailable_for_country_restriction?: boolean;
	related_items?: { parent_appid?: number };
	release?: { steam_release_date?: number; is_coming_soon?: boolean };
	best_purchase_option?: object;
	purchase_options?: object[];
	package_groups?: { name?: string }[];
	purchase_notes?: { text_bbcode?: string }[];
}

const FOUND = 1;
const NO_PAGE = 15;
const GAME = 0;
const MOVED = 14; // The page forwards somewhere else
const USUAL_GROUPS = ['default', 'subscriptions'];
const EXPLAINS = /no longer|not available|unavailable|discontinued|shut(ting)? ?down|servers? (have|has|were|will)|end of service|retired/i;

function publisherNote(item: StoreItem): string | undefined {
	for (const { text_bbcode = '' } of item.purchase_notes ?? []) {
		const text = text_bbcode
			.replace(/\[\/?[a-z*][^\]]*\]/gi, '')
			.replace(/\s+/g, ' ')
			.trim();
		if (EXPLAINS.test(text)) return text.length > 300 ? `${text.slice(0, 299)}…` : text;
	}
	return undefined;
}

/** Undefined means Steam gave no usable answer, so the game stays "not checked yet". */
export function classify(item: StoreItem, memory: Memory): Verdict | undefined {
	if (item.success === NO_PAGE) {
		if (item.unvailable_for_country_restriction) return { status: 'region', reason: 'blocked' };
		if (memory.reviewed) return { status: 'removed', reason: 'gone-reviews' };
		if (memory.released) return { status: 'cannot-buy', reason: 'gone-date' };
		return { status: 'unsure', reason: 'gone' };
	}
	if (item.success !== FOUND) return undefined;
	if (item.type !== GAME && item.type !== MOVED) return { status: 'excluded', reason: '' };
	if (item.is_coming_soon || item.release?.is_coming_soon) return { status: 'excluded', reason: '' };
	if (item.best_purchase_option || item.purchase_options?.length) return { status: 'sold', reason: '' };
	if (item.is_free) return item.unlisted ? { status: 'free-hidden', reason: 'hidden' } : { status: 'sold', reason: '' };

	const note = publisherNote(item);
	const verdict = (status: Status, reason: Reason): Verdict => (note ? { status, reason, note } : { status, reason });
	if (item.type === MOVED) {
		// Without its own release date it is a part of another game, such as a separate multiplayer entry.
		const ownGame = !!item.release?.steam_release_date && !item.related_items?.parent_appid;
		return ownGame ? verdict('cannot-buy', 'moved') : { status: 'excluded', reason: '' };
	}
	if (!item.unlisted) return verdict('cannot-buy', 'listed');
	// Still selling extras for a hidden game suggests it was replaced, not dropped.
	if (item.package_groups?.some((group) => !USUAL_GROUPS.includes(group.name ?? 'default'))) return verdict('cannot-buy', 'extras');
	return verdict('removed', 'hidden');
}

/** Worth asking about a second country before calling it gone. */
export function needsSecondLook(verdict: Verdict): boolean {
	return !['sold', 'excluded', 'free-hidden', 'region'].includes(verdict.status);
}

/** Combines the answer for the user's country with the answer for another one. */
export function withOtherCountry(home: Verdict, other: Verdict | undefined): Verdict {
	return other?.status === 'sold' || other?.status === 'free-hidden' ? { status: 'region', reason: 'elsewhere' } : home;
}

export const LABELS: Record<Status, string> = {
	removed: 'Removed from the store',
	'cannot-buy': "Can't be bought right now",
	'free-hidden': 'Free, but not listed',
	region: 'Not sold in your country',
	unsure: 'Not sure',
	sold: 'Still on the store',
	excluded: 'Not sold on its own, or not out yet',
};

export const REASONS: Record<Reason, string> = {
	hidden: 'Steam hides it from the store and offers no way to buy it.',
	extras: 'Steam hides it and offers no way to buy it, but still sells extras for it. A newer version may have replaced it.',
	listed: 'It still has a store page, but nothing to buy there.',
	moved: 'Its store page now leads somewhere else.',
	'gone-reviews': 'Its store page is gone, but Steam still remembers its reviews.',
	'gone-date': 'It has a Steam release date but no store page. It was probably removed.',
	gone: 'Steam shows no store page. It may have been removed, may never have had one, or may need you to be signed in.',
	blocked: "Steam says it isn't available in your country.",
	elsewhere: "Steam doesn't sell it in your country, but does in another.",
	'': '',
};
