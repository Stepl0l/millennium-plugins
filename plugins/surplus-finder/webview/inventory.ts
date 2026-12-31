// Runs in Steam's inventory page, apart from that page's own code: it can see and add elements but not call Steam's
// functions directly. It marks spare items and adds views for spares and card sets. Choosing an item selects it in Steam's
// own panel, and Sell opens Steam's own sell window, where the user sets the price and confirms.
import { view, type CardSet, type Sort, type Surplus } from '../frontend/inventory';
import { countValue, money, priceSpares, PRICE_PAUSE, Stopped, sumSpares, Trouble, type Account, type SparePrices, type Value, type Wanted } from './value';

interface Shared {
	steamId: string;
	/** Start with the spares showing. */
	open: boolean;
	/** Open the sell window for this kind of item. */
	sell?: string;
	progress?: string;
	problem?: string;
	note?: string;
	result?: { date: number; read: number; items: Surplus[]; sets?: CardSet[] };
}

const PATH = /^\/(id|profiles)\/[^/]+\/inventory\/?$/;
const ITEMS = '753_6_'; // Steam community items: cards, backgrounds, emoticons.
const CHECK_MS = 700;
const SELL_CHECK_MS = 250;
const SELL_WAIT_MS = 30_000; // Steam may have to load much of a big inventory before it reaches the item.
const VALUE_STORE = 'surplus-finder.value.';
const SPARES_STORE = 'surplus-finder.spares.';
const STEAM_APP = 753; // Cards, backgrounds and emoticons are all sold as Steam's own items.
const PRICE_NOTE = "at the lowest price on the Market before Steam's fee";
const STYLE = `
#sf-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;margin:0 0 12px;padding:10px 12px;border-radius:6px;background:#0000004d;color:#c6d4df;font-size:13px;line-height:18px}
#sf-bar .sf-text{flex:1 1 180px;min-width:0}
#sf-bar b{color:#fff;font-weight:600}
#sf-bar small{display:block;color:#8f98a0;font-size:12px}
#sf-bar button{padding:6px 14px;border:0;border-radius:4px;background:#ffffff1f;color:#fff;font:inherit;cursor:pointer}
#sf-bar button:hover{background:#ffffff38}
#sf-bar button.sf-main{background:var(--gd-accent,#1a9fff);color:#fff;text-shadow:0 1px 2px #0009}
#sf-bar button:disabled{opacity:.5;cursor:default}
#sf-value,#sf-spares{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;width:100%;padding-top:10px;border-top:1px solid #ffffff1a}
#sf-tools{display:flex;gap:8px;width:100%}
#sf-tools input{flex:1;min-width:0;padding:6px 10px;border:1px solid #ffffff26;border-radius:4px;background:#0000004d;color:#fff;font:inherit}
#sf-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:10px;margin-bottom:16px}
#sf-grid .sf-tile{display:flex;flex-direction:column;min-width:0}
#sf-grid .sf-item{display:block;flex:1;box-sizing:border-box;width:100%;min-width:0;padding:6px;border:1px solid #ffffff1a;border-radius:6px;background:#0000004d;color:#c6d4df;font:12px/16px Arial,sans-serif;text-align:left;cursor:pointer}
#sf-grid .sf-item:hover{background:#ffffff1a}
#sf-grid .sf-sell,#sf-sets button{margin-top:4px;padding:5px 10px;border:0;border-radius:4px;background:#5c7e10;color:#fff;font:bold 12px/16px Arial,sans-serif;cursor:pointer}
#sf-grid .sf-sell:hover,#sf-sets button:hover{background:#76a015}
#sf-sets{margin-bottom:16px;color:#c6d4df;font:13px/18px Arial,sans-serif}
#sf-sets div{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;padding:8px 4px;border-top:1px solid #ffffff1a}
#sf-sets span{flex:1 1 180px;min-width:0;overflow-wrap:anywhere}
#sf-sets b{color:#fff}
#sf-sets button{margin:0}
#sf-sets .sf-near button{background:#ffffff1f}
#sf-grid .sf-item[aria-pressed=true]{border-color:var(--gd-accent,#66c0f4);background:#ffffff1f}
#sf-grid img{display:block;width:100%;height:92px;object-fit:contain;margin-bottom:5px}
#sf-grid span{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#sf-grid .sf-name{color:#fff}
#sf-grid .sf-count{color:#a3cf06;font-weight:bold}
#sf-grid .sf-price{color:#fff}
#sf-grid .sf-price:empty{display:none}
.sf-mark{position:absolute;left:3px;top:3px;z-index:2;padding:0 5px;border-radius:3px;background:#5c7e10;color:#fff;font:bold 10px/15px Arial,sans-serif;pointer-events:none}
.sf-spares #inventories,.sf-spares #inventory_pagecontrols{display:none!important}
#sf-bar [hidden],#sf-grid[hidden],#sf-sets[hidden]{display:none!important}`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, name = '', text = ''): HTMLElementTagNameMap[K] {
	const element = document.createElement(tag);
	element.className = name;
	element.textContent = text;
	return element;
}

const count = (value: number, one: string) => `${value.toLocaleString()} ${one}${value === 1 ? '' : 's'}`;

/** The Steam ID whose inventory this page shows, once Steam has built it. */
function owner(): string {
	return document.querySelector('.inventory_ctn[id^="inventory_7656119"]')?.id.split('_')[1] ?? '';
}

async function ask(): Promise<Shared> {
	const reply: unknown = await frontend.get_spares();
	return typeof reply === 'string' ? JSON.parse(reply) : (reply as Shared);
}

function build(inventories: HTMLElement, first: Shared): void {
	let state = first;
	let sort: Sort = 'spare';
	let chosen = '';
	let setsOpen = false;
	let sellNote = '';
	let sellRun = 0;
	const nextCopy = new Map<string, number>();
	let marked = new Set<string>();
	let shownFor: unknown;

	const style = el('style', '', STYLE);
	const bar = el('div');
	bar.id = 'sf-bar';
	const text = el('div', 'sf-text');
	const toggle = el('button', 'sf-main');
	const setsButton = el('button');
	const checkButton = el('button');
	const tools = el('div');
	tools.id = 'sf-tools';
	const search = el('input');
	search.type = 'search';
	search.placeholder = 'Search spares by item or game';
	const sortButton = el('button');
	tools.append(search, sortButton);
	const valueRow = el('div');
	valueRow.id = 'sf-value';
	const valueText = el('div', 'sf-text');
	const valueButton = el('button');
	valueRow.append(valueText, valueButton);
	const sparesRow = el('div');
	sparesRow.id = 'sf-spares';
	const sparesText = el('div', 'sf-text');
	const sparesButton = el('button');
	sparesRow.append(sparesText, sparesButton);
	bar.append(text, toggle, setsButton, checkButton, tools, sparesRow, valueRow);
	const setList = el('div');
	setList.id = 'sf-sets';
	const grid = el('div');
	grid.id = 'sf-grid';
	inventories.before(style, bar, setList, grid);

	const items = () => state.result?.items ?? [];
	const showing = () => document.body.classList.contains('sf-spares');

	/** Steam's page follows its own item links, so this selects the item in the panel beside the list. */
	function select(assetid: string): void {
		const hash = `#${ITEMS}${assetid}`;
		// Picking an item in Steam's own list does not change the address, so the same address may need following again.
		if (location.hash === hash) dispatchEvent(new HashChangeEvent('hashchange'));
		else location.hash = hash;
	}

	function say(note: string): void {
		sellNote = note;
		draw();
	}

	/** A link that runs a little code as part of Steam's page, like Steam's own links do. The code answers in `l.dataset.state`. */
	function pageLink(id: string, code: string): HTMLAnchorElement {
		document.getElementById(id)?.remove();
		const link = el('a');
		link.id = id;
		link.hidden = true;
		link.href = `javascript:void function(l){${code}}(document.getElementById('${id}'))`;
		bar.append(link);
		return link;
	}

	/** Which inventories have something in them, and the wallet's currency, as Steam's page knows them. */
	async function account(): Promise<Account> {
		const link = pageLink(
			'sf-account-link',
			`if(!l)return;var a=window.g_rgAppContextData||{},w=window.g_rgWalletInfo||{},p=[];for(var i in a)for(var c in a[i].rgContexts)if(a[i].rgContexts[c].asset_count)p.push({appid:Number(i),contextid:String(c),name:String(a[i].name)});l.dataset.state=encodeURIComponent(JSON.stringify({places:p,currency:Number(w.wallet_currency)||1,country:String(w.wallet_country||window.g_strCountryCode||'US')}))`,
		);
		link.click();
		await new Promise((done) => setTimeout(done, SELL_CHECK_MS));
		link.remove();
		const found: Account | undefined = link.dataset.state ? JSON.parse(decodeURIComponent(link.dataset.state)) : undefined;
		if (!found?.places.length) throw new Trouble('Steam has not listed your inventories on this page. Reload it and try again.');
		return found;
	}

	/** The count under way. Only one runs at a time, because Steam limits how often prices can be asked for. */
	let counting: { stop: AbortController; what: 'all' | 'spares' } | undefined;
	let value: Value | undefined;
	let valueDate = 0;
	let valueNote = '';
	let spares: SparePrices | undefined;
	let sparesDate = 0;
	let sparesNote = '';
	const stored = (store: string) => {
		try {
			return JSON.parse(localStorage.getItem(store + first.steamId) ?? 'null');
		} catch {
			return null; // A damaged copy is ignored; the next count replaces it.
		}
	};
	const keep = (store: string, data: object) => {
		try {
			localStorage.setItem(store + first.steamId, JSON.stringify(data));
		} catch {
			// Without room, the result is only shown until the page closes.
		}
	};
	const savedValue = stored(VALUE_STORE);
	if (typeof savedValue?.value?.total === 'number' && Array.isArray(savedValue.value.places)) [value, valueDate] = [savedValue.value, savedValue.date];
	const savedSpares = stored(SPARES_STORE);
	if (savedSpares?.spares?.each && typeof savedSpares.spares.sample === 'string') [spares, sparesDate] = [savedSpares.spares, savedSpares.date];

	function drawValue(): void {
		const lines: string[] = [];
		if (value && value.places.length > 1) {
			const shown = value.places.slice(0, 4).map(({ name, total }) => `${name} ${money(total, value!.sample)}`);
			lines.push(shown.join(' · ') + (value.places.length > 4 ? ` · ${value.places.length - 4} more` : ''));
		}
		if (value) lines.push(`${value.priced.toLocaleString()} of ${count(value.sellable, 'sellable item')} priced, ${PRICE_NOTE}`);
		if (valueNote) lines.push(valueNote);
		else if (value) lines.push(`Counted ${new Date(valueDate).toLocaleString()}.`);
		else lines.push('What everything here would list for on the Market. Big inventories take a while the first time.');
		const about = value ? `${value.left ? 'At least' : 'About'} ${money(value.total, value.sample)}` : 'Inventory value';
		valueText.replaceChildren(el('b', '', value ? `Inventory value: ${about.toLowerCase()}` : about), ...lines.map((line) => el('small', '', line)));
		valueButton.textContent = counting?.what === 'all' ? 'Stop' : value?.left ? 'Continue' : value ? 'Count again' : 'Count value';
		valueButton.disabled = counting?.what === 'spares';
		drawSpares();
	}

	/** The spares that can be sold, in the form the price list uses. */
	const wantedSpares = (): Wanted[] =>
		items().flatMap((item) => (item.hash && item.sellable?.length ? [{ appid: STEAM_APP, hash: item.hash, count: item.sellable.length }] : []));

	function drawSpares(): void {
		const wanted = wantedSpares();
		sparesRow.hidden = !wanted.length;
		const sum = spares && sumSpares(wanted, spares);
		const known = spares && sum && sum.left < wanted.length ? { ...sum, sample: spares.sample } : undefined;
		const lines: string[] = [];
		if (known) lines.push(`${known.priced.toLocaleString()} of ${count(known.sellable, 'sellable spare')} priced, ${PRICE_NOTE}`);
		if (sparesNote) lines.push(sparesNote);
		else if (known) lines.push(`Priced ${new Date(sparesDate).toLocaleString()}.`);
		else {
			const minutes = Math.ceil((wanted.length * PRICE_PAUSE) / 60_000);
			lines.push(`What your spares would list for on the Market. Takes up to about ${count(minutes, 'minute')}.`);
		}
		sparesText.replaceChildren(
			el('b', '', known ? `Spares value: ${known.left ? 'at least' : 'about'} ${money(known.total, known.sample)}` : 'Spares value'),
			...lines.map((line) => el('small', '', line)),
		);
		sparesButton.textContent = counting?.what === 'spares' ? 'Stop' : known?.left ? 'Continue' : known ? 'Price again' : 'Price spares';
		sparesButton.disabled = counting?.what === 'all';
		// Changed in place: building the list again would lose which copy comes next.
		for (const one of grid.querySelectorAll<HTMLElement>('.sf-price')) one.textContent = priceText(one.dataset.hash!);
	}

	function priceText(hash: string): string {
		const price = spares?.each[hash];
		if (price === undefined) return '';
		return price ? `${money(price, spares!.sample)} each` : 'None for sale';
	}

	/** Runs one count and shows how it goes. `work` gets a way to show progress. */
	async function run(what: 'all' | 'spares', work: (signal: AbortSignal, show: (text: string) => void) => Promise<void>): Promise<void> {
		if (counting) return;
		const stop = new AbortController();
		counting = { stop, what };
		const note = (text: string) => {
			if (what === 'all') valueNote = text;
			else sparesNote = text;
			drawValue();
		};
		let last = '';
		try {
			await work(stop.signal, (text) => void (stop.signal.aborted || note(text)));
		} catch (error) {
			if (!(error instanceof Stopped || error instanceof Trouble)) console.error('[Surplus Finder] Counting failed:', String(error));
			last = error instanceof Stopped ? 'Stopped. The prices found so far are kept.' : error instanceof Trouble ? error.message : 'Something went wrong. Try again later.';
		} finally {
			counting = undefined;
			note(last);
		}
	}

	const countAll = () =>
		run('all', async (signal, show) => {
			const keepValue = (now?: Value) => {
				if (!now) return;
				[value, valueDate] = [now, Date.now()];
				keep(VALUE_STORE, { value, date: valueDate });
			};
			show('Looking for your inventories…');
			keepValue(
				await countValue(first.steamId, await account(), signal, (text, now) => {
					keepValue(now);
					show(text);
				}),
			);
		});

	const countSpares = () =>
		run('spares', async (signal, show) => {
			const keepSpares = (now: SparePrices) => {
				[spares, sparesDate] = [now, Date.now()];
				keep(SPARES_STORE, { spares, date: sparesDate });
			};
			show('Getting ready…');
			keepSpares(
				await priceSpares(await account(), wantedSpares(), signal, (text, now) => {
					keepSpares(now);
					show(text);
				}),
			);
		});

	/**
	 * Presses Steam's own Sell once Steam has selected the right copy. Steam's Sell button is a link like the one made
	 * here; this one first makes sure of the item, and reports back through an attribute.
	 */
	async function sell(item: Surplus): Promise<void> {
		const copies = item.sellable ?? [];
		if (!copies.length) return;
		const next = nextCopy.get(item.classid) ?? 0;
		nextCopy.set(item.classid, next + 1);
		const assetid = copies[next % copies.length];
		if (!/^\d+$/.test(assetid)) return;
		const run = ++sellRun;
		choose(item);
		say(`Opening Steam's sell window for ${item.name}…`);
		select(assetid);
		const link = pageLink(
			'sf-sell-link',
			`if(!l||l.dataset.state==='open')return;var i=window.g_ActiveInventory&&g_ActiveInventory.selectedItem;l.dataset.state=typeof SellCurrentSelection!=='function'?'changed':!window.g_bMarketAllowed?'market':i&&String(i.assetid)==='${assetid}'?'open':'wait';if(l.dataset.state==='open')SellCurrentSelection()`,
		);
		let answer: string | undefined;
		for (const end = Date.now() + SELL_WAIT_MS; Date.now() < end; ) {
			await new Promise((done) => setTimeout(done, SELL_CHECK_MS));
			if (run !== sellRun) return; // Another item was picked meanwhile.
			answer = link.dataset.state;
			if (answer && answer !== 'wait') break;
			link.click();
		}
		link.remove();
		if (answer === 'open') say('');
		else if (answer === 'market') say("Steam doesn't let this account sell on the Community Market right now.");
		else if (answer === 'wait') say(`Steam could not find that copy of ${item.name}. If you already sold it, press Check again.`);
		else say("Steam's sell window could not be opened. Select the item and use Steam's own Sell button.");
	}

	function choose(item: Surplus): void {
		chosen = item.classid;
		for (const one of grid.querySelectorAll<HTMLElement>('.sf-item')) one.setAttribute('aria-pressed', String(one.dataset.id === chosen));
	}

	function setRow(set: CardSet): HTMLElement {
		const row = el('div', set.ready ? '' : 'sf-near');
		const label = el('span');
		const ready = `${count(set.ready, 'full set')} ready to craft`;
		label.append(el('b', '', set.game + (set.foil ? ' (foil)' : '')), ` ${set.ready ? ready : `${set.have} of ${set.size} cards. Missing ${set.missing ?? 'one card'}`}`);
		const button = el('button', '', set.ready ? 'Craft badge' : 'View badge');
		button.onclick = () => location.assign(`/profiles/${state.steamId}/gamecards/${set.appid}/${set.foil ? '?border=1' : ''}`);
		row.append(label, button);
		return row;
	}

	function tile(item: Surplus): HTMLElement {
		const holder = el('div', 'sf-tile');
		const button = el('button', 'sf-item');
		button.dataset.id = item.classid;
		button.type = 'button';
		button.title = `${item.name}\n${item.game}\nYou have ${item.count}. ${item.copies.length > 1 ? 'Click again for the next copy.' : ''}`;
		button.setAttribute('aria-pressed', String(item.classid === chosen));
		if (item.icon) {
			const image = el('img');
			image.alt = '';
			image.loading = 'lazy';
			image.src = `https://community.fastly.steamstatic.com/economy/image/${item.icon}/96fx96f`;
			button.append(image);
		}
		button.append(el('span', 'sf-count', `${item.spare} spare`), el('span', 'sf-name', item.name), el('span', '', item.game));
		if (item.hash && item.sellable?.length) {
			const price = el('span', 'sf-price', priceText(item.hash));
			price.dataset.hash = item.hash;
			button.append(price);
		}
		let next = 0;
		button.onclick = () => {
			sellRun++;
			sellNote = '';
			choose(item);
			select(item.copies[next++ % item.copies.length]);
			draw();
		};
		holder.append(button);
		if (item.sellable?.length) {
			const sellButton = el('button', 'sf-sell', 'Sell');
			sellButton.type = 'button';
			sellButton.title = "Opens Steam's sell window. You set the price and confirm there.";
			sellButton.onclick = () => void sell(item);
			holder.append(sellButton);
		}
		return holder;
	}

	function drawGrid(): void {
		const found = view(items(), 'all', sort, search.value);
		grid.replaceChildren(...(found.length ? found.map(tile) : [el('div', '', 'Nothing matches.')]));
	}

	function draw(): void {
		const { result, progress, problem, note } = state;
		if (!items().length) document.body.classList.remove('sf-spares');
		const spares = items().reduce((sum, item) => sum + item.spare, 0);
		const title = el('b', '', result ? (spares ? count(spares, 'spare item') : 'No spares found') : 'Find your spare items');
		const old = !result ? undefined : !result.sets ? 'Check again to get Sell buttons, prices and card sets.' : items().some((item) => item.sellable?.length && item.hash === undefined) ? 'Check again to get prices for your spares.' : undefined;
		const detail = progress ?? (sellNote || undefined) ?? problem ?? note ?? old ?? (result ? `Checked ${new Date(result.date).toLocaleString()}. Check again after you sell or trade.` : 'Cards, backgrounds and emoticons you have more than once.');
		text.replaceChildren(title, el('small', '', detail));
		toggle.hidden = !items().length;
		toggle.textContent = showing() ? 'Show everything' : 'Show only spares';
		const sets = result?.sets ?? [];
		const ready = sets.filter((set) => set.ready).length;
		setsButton.hidden = !sets.length;
		setsButton.textContent = setsOpen ? 'Hide card sets' : ready ? `Card sets (${ready} ready)` : 'Card sets';
		setList.hidden = !setsOpen || !sets.length;
		checkButton.textContent = progress ? 'Cancel' : result ? 'Check again' : 'Check my inventory';
		tools.hidden = grid.hidden = !showing();
		sortButton.textContent = sort === 'spare' ? 'Sorted by most spares' : 'Sorted by game';
		if (shownFor !== result?.date) {
			shownFor = result?.date;
			marked = new Set(items().flatMap((item) => item.copies));
			for (const mark of document.querySelectorAll('.sf-mark')) mark.remove();
			nextCopy.clear();
			setList.replaceChildren(...sets.map(setRow));
			drawGrid();
			drawSpares();
		}
	}

	function show(on: boolean): void {
		document.body.classList.toggle('sf-spares', on && items().length > 0);
		draw();
	}

	/** Steam builds its item boxes a page at a time, so new ones are looked for regularly. */
	function mark(): void {
		for (const box of document.querySelectorAll(`.item[id^="${ITEMS}"]`)) {
			if (marked.has(box.id.slice(ITEMS.length)) && !box.querySelector('.sf-mark')) box.append(el('div', 'sf-mark', 'SPARE'));
		}
	}

	let busy = false;
	async function refresh(): Promise<void> {
		if (busy) return;
		busy = true;
		try {
			state = await ask();
			if (state.open) show(true);
			else draw();
			sellAsked();
		} catch (error) {
			console.warn('[Surplus Finder] The plugin did not answer:', String(error));
		} finally {
			busy = false;
		}
	}

	/** Sell was pressed on the plugin's own page. */
	function sellAsked(): void {
		const item = state.sell && items().find((one) => one.classid === state.sell);
		state.sell = undefined;
		if (item) void sell(item);
	}

	valueButton.onclick = () => (counting ? counting.stop.abort() : void countAll());
	sparesButton.onclick = () => (counting ? counting.stop.abort() : void countSpares());
	setsButton.onclick = () => {
		setsOpen = !setsOpen;
		draw();
	};
	toggle.onclick = () => show(!showing());
	checkButton.onclick = async () => {
		await (state.progress ? frontend.stop_check() : frontend.start_check());
		await refresh();
	};
	search.oninput = drawGrid;
	sortButton.onclick = () => {
		sort = sort === 'spare' ? 'game' : 'spare';
		draw();
		drawGrid();
	};

	// The plugin's page can send the user here while this page is already open.
	addEventListener('hashchange', () => location.hash === '#753_6' && void refresh());
	drawValue();
	draw();
	show(first.open);
	sellAsked();
	mark();
	setInterval(() => {
		mark();
		if (state.progress) void refresh();
	}, CHECK_MS);
}

export default async function main(): Promise<void> {
	if (location.hostname !== 'steamcommunity.com' || !PATH.test(location.pathname)) return;
	// Steam fills the page in after it loads. Give up quietly if this isn't a normal inventory page.
	for (let tries = 0; tries < 60; tries++) {
		const inventories = document.getElementById('inventories');
		const id = owner();
		if (inventories && id) {
			const state = await ask();
			// Someone else's inventory: nothing to add.
			if (state.steamId === id && !document.getElementById('sf-bar')) build(inventories, state);
			return;
		}
		await new Promise((done) => setTimeout(done, 500));
	}
}
