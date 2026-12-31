// Made-up inventories in the shape of Steam's replies. No real account, item or game is used.
export const KIND = { card: 'item_class_2', background: 'item_class_3', emoticon: 'item_class_4', booster: 'item_class_5' };
export interface Entry {
	classid: string;
	copies: number;
	kind?: keyof typeof KIND;
	foil?: boolean;
	appid?: number;
	game?: string;
	name?: string;
	tradable?: number;
	marketable?: number;
	instanceid?: string;
}

export const description = (entry: Entry) => ({
	appid: 753,
	classid: entry.classid,
	instanceid: entry.instanceid ?? '0',
	icon_url: 'made-up-icon',
	tradable: entry.tradable ?? 1,
	marketable: entry.marketable ?? 1,
	name: entry.name ?? `Item ${entry.classid}`,
	market_hash_name: `${entry.appid ?? 10}-${entry.name ?? `Item ${entry.classid}`}`,
	market_fee_app: entry.appid ?? 10,
	tags: [
		{ category: 'Game', internal_name: `app_${entry.appid ?? 10}`, localized_tag_name: entry.game ?? `Game ${entry.appid ?? 10}` },
		...((entry.kind ?? 'card') === 'card'
			? [{ category: 'cardborder', internal_name: entry.foil ? 'cardborder_1' : 'cardborder_0', localized_tag_name: 'x' }]
			: []),
		{ category: 'item_class', internal_name: KIND[entry.kind ?? 'card'], localized_tag_name: 'x' },
	],
});

/** Splits an inventory into replies like Steam's, `size` items each. */
export function replies(entries: Entry[], size = 1000): any[] {
	let next = 1;
	const assets = entries.flatMap((entry) =>
		Array.from({ length: entry.copies }, () => ({
			appid: 753,
			contextid: '6',
			assetid: String(next++),
			classid: entry.classid,
			instanceid: entry.instanceid ?? '0',
			amount: '1',
		})),
	);
	if (!assets.length) return [{ total_inventory_count: 0, success: 1, rwgrsn: -2 }];
	const pages = [];
	for (let i = 0; i < assets.length; i += size) {
		const part = assets.slice(i, i + size);
		const used = new Set(part.map((asset) => `${asset.classid}_${asset.instanceid}`));
		pages.push({
			assets: part,
			descriptions: entries.filter((entry) => used.has(`${entry.classid}_${entry.instanceid ?? '0'}`)).map(description),
			...(i + size < assets.length ? { more_items: 1, last_assetid: part.at(-1)!.assetid } : {}),
			total_inventory_count: assets.length,
			success: 1,
			rwgrsn: -2,
		});
	}
	return pages;
}
/** 5,000 items of 1,250 kinds, four copies each. */
export const big = (): Entry[] =>
	Array.from({ length: 1250 }, (_, i) => ({
		classid: String(9000 + i),
		copies: 4,
		appid: 100 + (i % 40),
		kind: (['card', 'card', 'background', 'emoticon'] as const)[i % 4],
		foil: i % 8 === 0,
	}));
