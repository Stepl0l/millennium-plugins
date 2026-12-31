// Adds up what an inventory, or only its spares, would list for on the Community Market. For the inventory it reads each of the user's own inventories and
// Steam's price for each kind of item, the same requests Steam's inventory page makes. Prices are kept for a day, so
// a count that was stopped carries on where it was.

export interface Place {
	appid: number;
	contextid: string;
	name: string;
}
/** What Steam's page knows: the inventories with something in them, and the wallet's currency. */
export interface Account {
	places: Place[];
	currency: number;
	country: string;
}
/** Something to get a price for. */
export interface Wanted {
	appid: number;
	/** Its name on the Market. */
	hash: string;
	count: number;
}
export interface Kind extends Wanted {
	place: string;
}
export interface SparePrices {
	/** The price of one, by Market name. 0 if nobody is selling it. */
	each: Record<string, number>;
	/** One of Steam's own price texts, to copy its currency style. */
	sample: string;
}
export interface Value {
	/** Inventories and their totals, highest first. */
	places: { name: string; total: number }[];
	total: number;
	/** Items with a price, and items that can be sold. */
	priced: number;
	sellable: number;
	/** Items the Market does not take. */
	unsellable: number;
	/** Kinds still without an answer from Steam. */
	left: number;
	/** One of Steam's own price texts, to copy its currency style. */
	sample: string;
}

const PAGE_SIZE = 2000;
const PAGE_PAUSE = 1500;
export const PRICE_PAUSE = 3_100; // Steam allows about 20 of these a minute.
const LIMIT_WAITS = [60_000, 120_000, 180_000];
const KEEP_MS = 24 * 60 * 60 * 1000;
const STORE = 'surplus-finder.prices.';

export class Stopped extends Error {}
export class Trouble extends Error {}
type Saved = Record<string, [amount: number, date: number]>;

/** Reads "$1,234.50", "1.234,50€", "12,--€", "¥ 1,200" and "12,50 pуб.". Gives undefined if there is no number. */
export function amount(text: string): number | undefined {
	const number = text.replace(/--/g, '00').match(/\d[\d.,\s']*/)?.[0].replace(/[\s']/g, '').replace(/[.,]+$/, '');
	if (!number) return undefined;
	const [, whole, cents] = number.match(/^(.*?)(?:[.,](\d{1,2}))?$/)!;
	return Number(`${whole.replace(/[.,]/g, '')}.${cents ?? 0}`);
}

/** Writes a total the way Steam wrote the sample. */
export function money(total: number, sample: string): string {
	const [, before = '', number = '', after = ''] = sample.match(/^(\D*)(\d.*\d|\d)(\D*)$/) ?? [];
	const digits = /[.,]\d{2}$/.test(number) || after.includes('--') ? 2 : 0;
	return `${before}${total.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })}${after.replace(/^[.,]--/, '')}`;
}

async function pause(ms: number, signal: AbortSignal): Promise<void> {
	if (signal.aborted) throw new Stopped();
	await new Promise<void>((resolve, reject) => {
		const stop = () => (clearTimeout(timer), reject(new Stopped()));
		const timer = setTimeout(() => (signal.removeEventListener('abort', stop), resolve()), ms);
		signal.addEventListener('abort', stop, { once: true });
	});
}

/** One request to Steam's own site. Waits and tries again when Steam asks for fewer. */
async function read(url: string, signal: AbortSignal, waits: number[], slowDown: (seconds: number) => void): Promise<any> {
	for (let tries = 0; ; tries++) {
		let reply: Response;
		try {
			reply = await fetch(url, { signal });
		} catch {
			if (signal.aborted) throw new Stopped();
			throw new Trouble('Steam could not be reached.');
		}
		if (reply.ok) return reply.json().catch(() => undefined);
		if (reply.status !== 429) return undefined;
		const wait = waits[tries];
		if (!wait) throw new Trouble('Steam is asking for fewer requests. Wait a while, then press Continue.');
		slowDown(wait / 1000);
		await pause(wait, signal);
	}
}

/** Steam's prices in the wallet's currency, kept between visits and shared by both counts. */
function openPrices(account: Account) {
	const store = STORE + account.currency;
	const keyOf = (kind: Wanted) => `${kind.appid}/${kind.hash}`;
	let saved: Saved & { sample?: any } = {};
	try {
		saved = JSON.parse(localStorage.getItem(store) ?? '{}') ?? {};
	} catch {
		// A damaged copy is replaced below.
	}
	const oldest = Date.now() - KEEP_MS;
	let sample = typeof saved.sample === 'string' ? saved.sample : '';
	const prices = new Map<string, [number, number]>(Object.entries(saved).filter(([, one]) => Array.isArray(one) && one[1] > oldest));

	function keep(): void {
		try {
			localStorage.setItem(store, JSON.stringify({ ...Object.fromEntries(prices), sample }));
		} catch {
			// Without room, the prices are only asked for again next time.
		}
	}

	return {
		sample: () => sample,
		/** 0 means nobody is selling it now; undefined means Steam has not answered yet. */
		of: (kind: Wanted) => prices.get(keyOf(kind))?.[0],
		/** Asks Steam for the prices that are missing. */
		async get(kinds: Wanted[], signal: AbortSignal, show: (text: string) => void): Promise<void> {
			// The kinds held most often first, so the total gets close early.
			const wanted = kinds.filter((kind) => !prices.has(keyOf(kind))).sort((a, b) => b.count - a.count);
			for (const [index, kind] of wanted.entries()) {
				const minutes = Math.ceil(((wanted.length - index) * PRICE_PAUSE) / 60_000);
				show(`Getting prices: ${index + 1} of ${wanted.length} kinds, about ${minutes} minute${minutes === 1 ? '' : 's'} left…`);
				const query = new URLSearchParams({ country: account.country, currency: String(account.currency), appid: String(kind.appid), market_hash_name: kind.hash });
				const reply = await read(`/market/priceoverview/?${query}`, signal, LIMIT_WAITS, (seconds) => show(`Steam asked to slow down. Carrying on in ${seconds} seconds…`));
				const text = reply?.success ? (reply.lowest_price ?? reply.median_price ?? '') : undefined;
				if (typeof text === 'string') {
					// No listing at all counts as an answer: nobody is selling it now.
					prices.set(keyOf(kind), [amount(text) ?? 0, Date.now()]);
					if (!sample && amount(text) !== undefined) sample = text;
					keep();
				}
				await pause(PRICE_PAUSE, signal);
			}
		},
	};
}

export async function countValue(steamId: string, account: Account, signal: AbortSignal, show: (text: string, value?: Value) => void): Promise<Value> {
	const kinds = new Map<string, Kind>();
	let unsellable = 0;
	for (const [index, place] of account.places.entries()) {
		show(`Reading ${place.name} (${index + 1} of ${account.places.length})…`);
		const seen = new Set<string>();
		for (let after = ''; ; ) {
			const url = `/inventory/${steamId}/${place.appid}/${place.contextid}?l=english&count=${PAGE_SIZE}${after && `&start_assetid=${after}`}`;
			const page = await read(url, signal, LIMIT_WAITS, (seconds) => show(`Steam asked to slow down. Trying again in ${seconds} seconds…`));
			if (!page || !Number(page.success)) throw new Trouble(`Steam did not send your ${place.name} inventory. Try again later.`);
			const about = new Map<string, any>((page.descriptions ?? []).map((one: any) => [`${one.classid}_${one.instanceid}`, one]));
			for (const asset of page.assets ?? []) {
				if (seen.has(asset.assetid)) continue;
				seen.add(asset.assetid);
				const item = about.get(`${asset.classid}_${asset.instanceid}`);
				const many = Number(asset.amount) || 1;
				if (!item?.marketable || !item.market_hash_name) {
					unsellable += many;
					continue;
				}
				const key = `${item.appid}/${item.market_hash_name}`;
				const kind = kinds.get(key) ?? { appid: Number(item.appid), hash: String(item.market_hash_name), count: 0, place: place.name };
				kind.count += many;
				kinds.set(key, kind);
			}
			await pause(PAGE_PAUSE, signal);
			if (!page.more_items || !page.last_assetid || page.last_assetid === after) break;
			after = String(page.last_assetid);
		}
	}

	const prices = openPrices(account);
	function sum(): Value {
		const places = new Map<string, number>();
		const value: Value = { places: [], total: 0, priced: 0, sellable: 0, unsellable, left: 0, sample: prices.sample() };
		for (const kind of kinds.values()) {
			value.sellable += kind.count;
			const price = prices.of(kind);
			if (price === undefined) value.left++;
			if (!price) continue;
			value.priced += kind.count;
			value.total += price * kind.count;
			places.set(kind.place, (places.get(kind.place) ?? 0) + price * kind.count);
		}
		value.places = [...places].map(([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total);
		return value;
	}
	await prices.get([...kinds.values()], signal, (text) => show(text, sum()));
	return sum();
}

/** Gets a price for each kind of spare. `count` is how many of it can be sold. */
export async function priceSpares(account: Account, spares: Wanted[], signal: AbortSignal, show: (text: string, prices: SparePrices) => void): Promise<SparePrices> {
	const prices = openPrices(account);
	const found = (): SparePrices => {
		const each = spares.map((kind) => [kind.hash, prices.of(kind)] as const).filter(([, price]) => price !== undefined);
		return { each: Object.fromEntries(each) as Record<string, number>, sample: prices.sample() };
	};
	await prices.get(spares, signal, (text) => show(text, found()));
	return found();
}

/** Adds up the spares that have a price. */
export function sumSpares(spares: Wanted[], { each }: SparePrices): { total: number; priced: number; sellable: number; left: number } {
	const sum = { total: 0, priced: 0, sellable: 0, left: 0 };
	for (const { hash, count } of spares) {
		const price = each[hash];
		sum.sellable += count;
		if (price === undefined) sum.left++;
		if (!price) continue;
		sum.priced += count;
		sum.total += price * count;
	}
	return sum;
}
