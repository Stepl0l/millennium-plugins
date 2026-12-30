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
}
export interface Surplus extends Item {
	spare: number;
	/** The spare copies themselves, so they can be marked in Steam's inventory. */
	copies: string[];
	/** The badge's level now, for cards. Left out if it could not be read. */
	level?: number;
}
/** Badge levels for one game. A game that is not in the list could not be read. */
export interface Levels {
	normal: number;
	foil: number;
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
export type Grouped = Item & { all: [string, number][] };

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
					all: [],
				};
				items.set(asset.classid, item);
			}
			item.count += asset.amount;
			item.all.push([asset.assetid, Number(found.tradable) + Number(found.marketable)]);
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

/** Keeps items with spares: every copy if the badge is finished, otherwise all but one. */
export function findSurplus(items: Grouped[], levels: Map<number, Levels>): Surplus[] {
	const result: Surplus[] = [];
	for (const { all, ...item } of items) {
		const known = item.type === 'card' ? levels.get(item.appid) : undefined;
		const level = known && (item.foil ? known.foil : known.normal);
		const spare = level !== undefined && level >= maxLevel(item) ? item.count : item.count - 1;
		// Keep the copy that is hardest to pass on, and call the others spare.
		const copies = [...all].sort((a, b) => a[1] - b[1]).map(([id]) => id).slice(spare === item.count ? 0 : 1);
		if (spare > 0) result.push({ ...item, assetid: copies[0] ?? item.assetid, spare, copies, ...(level === undefined ? {} : { level }) });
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
