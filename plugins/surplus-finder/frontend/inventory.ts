// Works out what is surplus. No Steam calls here, so all of it can be tested with made-up inventories.

export interface Asset {
	assetid: string;
	classid: string;
	instanceid: string;
	amount: number;
}
export interface Description {
	classid: string;
	instanceid: string;
	name: string;
	/** The item's name on the Market, the same in every language. */
	hash: string;
	icon: string;
	tradable: boolean;
	marketable: boolean;
	appid: number;
	tags: { category: string; internal: string; name: string }[];
}
export interface Page {
	assets: Asset[];
	descriptions: Description[];
	more: boolean;
	last: string;
	total: number;
}

export type ItemType = 'card' | 'background' | 'emoticon';
export interface Item {
	classid: string;
	/** One of the copies, used to open the item in Steam's inventory. */
	assetid: string;
	name: string;
	type: ItemType;
	foil: boolean;
	appid: number;
	game: string;
	icon: string;
	count: number;
	tradable: number;
	marketable: number;
	/** Its name on the Market, used to look up its price. Left out of lists saved by older versions. */
	hash?: string;
}
export interface Surplus extends Item {
	spare: number;
	/** The spare copies themselves, so they can be marked in Steam's inventory. */
	copies: string[];
	/** The spare copies that can be sold on the Market. Left out of lists saved by older versions. */
	sellable?: string[];
	/** The badge's level now, for cards. Left out if it could not be read. */
	level?: number;
}
/** Badge levels for one game. A game that is not in the list could not be read. */
export interface Levels {
	normal: number;
	foil: number;
}

/** One card of a game's set, with every name it is known by. */
export interface Card {
	title: string;
	names: string[];
}
/** A badge that can be made now, or that is one card short. */
export interface CardSet {
	appid: number;
	game: string;
	foil: boolean;
	/** Different cards held, and how many make a set. */
	have: number;
	size: number;
	/** How many times the badge can be crafted now. */
	ready: number;
	/** The one card that is missing, if it is known. */
	missing?: string;
}

export const MAX_NORMAL = 5;
export const MAX_FOIL = 1;
export const maxLevel = (item: { foil: boolean }) => (item.foil ? MAX_FOIL : MAX_NORMAL);

const TYPES: Record<string, ItemType> = { item_class_2: 'card', item_class_3: 'background', item_class_4: 'emoticon' };

/** Raised when Steam's reply does not look the way this plugin expects. */
export class ChangedFormat extends Error {}

const text = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');
const list = (value: unknown): any[] => {
	if (value == null) return [];
	if (!Array.isArray(value)) throw new ChangedFormat('expected a list');
	return value;
};

/** Checks one page of Steam's reply. The client and the public address use the same field names. */
export function readPage(raw: any): Page {
	if (!raw || typeof raw !== 'object') throw new ChangedFormat('the reply is not an object');
	const total = Number(raw.total_inventory_count ?? NaN);
	const assets = list(raw.assets).map((asset): Asset => {
		const [assetid, classid] = [text(asset?.assetid), text(asset?.classid)];
		if (!/^\d+$/.test(assetid) || !/^\d+$/.test(classid)) throw new ChangedFormat('an item has no id');
		const amount = Number(asset.amount ?? 1);
		return { assetid, classid, instanceid: text(asset.instanceid) || '0', amount: amount >= 1 ? Math.floor(amount) : 1 };
	});
	if (!assets.length && total !== 0) throw new ChangedFormat('no items and no count of zero');
	const descriptions = list(raw.descriptions).map(
		(item): Description => ({
			classid: text(item?.classid),
			instanceid: text(item?.instanceid) || '0',
			name: text(item?.name),
			hash: text(item?.market_hash_name),
			icon: text(item?.icon_url),
			tradable: Boolean(Number(item?.tradable ?? 0)),
			marketable: Boolean(Number(item?.marketable ?? 0)),
			appid: Number(item?.market_fee_app) || 0,
			tags: list(item?.tags).map((tag) => ({
				category: text(tag?.category),
				internal: text(tag?.internal_name),
				name: text(tag?.localized_tag_name ?? tag?.name),
			})),
		}),
	);
	return { assets, descriptions, more: Boolean(Number(raw.more_items ?? 0)), last: text(raw.last_assetid), total: total || 0 };
}

/** An item with each copy's id, and how freely that copy can be passed on. */
export type Grouped = Item & { all: [id: string, freedom: number, marketable: boolean][] };

const key = (item: { classid: string; instanceid: string }) => `${item.classid}_${item.instanceid}`;

/**
 * Groups cards, backgrounds and emoticons by class. Foil cards have their own class, so they never mix with normal ones.
 * `unknown` counts items Steam sent no usable description for.
 */
export function groupItems(pages: Page[]): { items: Grouped[]; read: number; unknown: number } {
	const descriptions = new Map<string, Description>();
	for (const page of pages) for (const item of page.descriptions) descriptions.set(key(item), item);

	const items = new Map<string, Grouped>();
	const seen = new Set<string>();
	let unknown = 0;
	for (const page of pages) {
		for (const asset of page.assets) {
			// An item can turn up on two pages if the inventory changes while it is being read.
			if (seen.has(asset.assetid)) continue;
			seen.add(asset.assetid);
			const found = descriptions.get(key(asset));
			const tag = (category: string) => found?.tags.find((one) => one.category === category);
			const kind = tag('item_class')?.internal;
			if (!found || !kind) {
				unknown++;
				continue;
			}
			const type = TYPES[kind];
			if (!type) continue; // Booster packs, gems and so on.
			let item = items.get(asset.classid);
			if (!item) {
				const game = tag('Game');
				item = {
					classid: asset.classid,
					assetid: asset.assetid,
					name: found.name || 'Unnamed item',
					type,
					foil: type === 'card' && tag('cardborder')?.internal === 'cardborder_1',
					appid: found.appid || Number(game?.internal.replace(/^app_/, '')) || 0,
					game: game?.name || 'Unknown game',
					icon: found.icon,
					count: 0,
					tradable: 0,
					marketable: 0,
					hash: found.hash,
					all: [],
				};
				items.set(asset.classid, item);
			}
			item.count += asset.amount;
			item.all.push([asset.assetid, Number(found.tradable) + Number(found.marketable), found.marketable]);
			if (found.tradable) item.tradable += asset.amount;
			if (found.marketable) item.marketable += asset.amount;
		}
	}
	if (seen.size && unknown === seen.size) throw new ChangedFormat('no item has a usable description');
	return { items: [...items.values()], read: seen.size, unknown };
}

/** Games whose badge level matters: those the user holds cards for. */
export const gamesWithCards = (items: Item[]): number[] => [
	...new Set(items.filter((item) => item.type === 'card' && item.appid).map((item) => item.appid)),
];

const SHORT_BY = 1;
const SMALLEST_SET = 5;
const setKey = (item: { appid: number; foil: boolean }) => `${item.appid}_${item.foil}`;
const plain = (name: string) =>
	name
		.replace(/\s*\((?:foil )?(?:trading card|foil)\)$/i, '')
		.trim()
		.toLocaleLowerCase();

function cardsByBadge(items: Item[]): Map<string, Item[]> {
	const badges = new Map<string, Item[]>();
	for (const item of items) {
		if (item.type !== 'card' || !item.appid) continue;
		badges.set(setKey(item), [...(badges.get(setKey(item)) ?? []), item]);
	}
	return badges;
}

/** How many more times a badge can be crafted. An unknown level counts as none made yet. */
function levelsLeft(item: Item, levels: Map<number, Levels>): number {
	const known = levels.get(item.appid);
	return Math.max(0, maxLevel(item) - (known ? (item.foil ? known.foil : known.normal) : 0));
}

/** Games worth asking Steam's card list for: enough different cards to be close to a set, and a badge that can still grow. */
export const gamesNearSet = (items: Item[], levels: Map<number, Levels>): number[] => [
	...new Set(
		[...cardsByBadge(items).values()]
			.filter((cards) => cards.length >= SMALLEST_SET - SHORT_BY && levelsLeft(cards[0], levels) > 0)
			.map((cards) => cards[0].appid),
	),
];

/** Badges that can be made now, then those one card short. */
export function findSets(items: Item[], levels: Map<number, Levels>, lists: Map<number, Card[]>): CardSet[] {
	const sets: CardSet[] = [];
	for (const cards of cardsByBadge(items).values()) {
		const { appid, game, foil } = cards[0];
		const list = lists.get(appid);
		const left = levelsLeft(cards[0], levels);
		// More different cards than the set has means the list is not the one we think it is.
		if (!list || !left || cards.length > list.length || list.length - cards.length > SHORT_BY) continue;
		const set: CardSet = { appid, game, foil, have: cards.length, size: list.length, ready: 0 };
		if (cards.length === list.length) set.ready = Math.min(left, ...cards.map((card) => card.count));
		else {
			const held = new Set(cards.map((card) => plain(card.name)));
			const absent = list.filter((card) => !card.names.some((name) => held.has(plain(name))));
			if (absent.length === 1) set.missing = absent[0].title;
		}
		sets.push(set);
	}
	const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;
	return sets.sort((a, b) => Number(b.ready > 0) - Number(a.ready > 0) || order(a.game, b.game) || Number(a.foil) - Number(b.foil));
}

/**
 * Keeps items with spares. Every copy is spare if the badge is finished. Otherwise one is kept, or for a card as many
 * as the sets that can be made now need.
 */
export function findSurplus(items: Grouped[], levels: Map<number, Levels>, sets: CardSet[] = []): Surplus[] {
	const ready = new Map(sets.map((set) => [setKey(set), set.ready]));
	const result: Surplus[] = [];
	for (const { all, ...item } of items) {
		const known = item.type === 'card' ? levels.get(item.appid) : undefined;
		const level = known && (item.foil ? known.foil : known.normal);
		const spare = level !== undefined && level >= maxLevel(item) ? item.count : item.count - Math.max(1, (item.type === 'card' && ready.get(setKey(item))) || 0);
		// Keep the copy that is hardest to pass on, and call the others spare.
		const free = [...all].sort((a, b) => a[1] - b[1]).slice(item.count - spare);
		const copies = free.map(([id]) => id);
		const sellable = free.filter(([, , marketable]) => marketable).map(([id]) => id);
		if (spare > 0) result.push({ ...item, assetid: copies[0] ?? item.assetid, spare, copies, sellable, ...(level === undefined ? {} : { level }) });
	}
	return result;
}

export type TypeFilter = 'all' | 'card' | 'foil' | 'background' | 'emoticon';
export type Sort = 'spare' | 'game';

export function matches(item: Surplus, filter: TypeFilter): boolean {
	if (filter === 'all') return true;
	if (filter === 'foil') return item.foil;
	return item.type === filter && !item.foil;
}

export function view(items: Surplus[], filter: TypeFilter, sort: Sort, search: string): Surplus[] {
	const words = search.toLocaleLowerCase().split(/\s+/).filter(Boolean);
	const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;
	const byGame = (a: Surplus, b: Surplus) => order(a.game, b.game) || order(a.name, b.name);
	return items
		.filter((item) => {
			const name = `${item.name} ${item.game}`.toLocaleLowerCase();
			return matches(item, filter) && words.every((word) => name.includes(word));
		})
		.sort(sort === 'game' ? byGame : (a, b) => b.spare - a.spare || byGame(a, b));
}
