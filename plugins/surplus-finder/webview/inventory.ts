// Runs in Steam's inventory page, apart from that page's own code: it can see and add elements but not call Steam's
// functions. It marks spare items and adds a view with only those. Choosing one selects it in Steam's own panel.
import { view, type Sort, type Surplus } from '../frontend/inventory';

interface Shared {
	steamId: string;
	/** Start with the spares showing. */
	open: boolean;
	progress?: string;
	problem?: string;
	note?: string;
	result?: { date: number; read: number; items: Surplus[] };
}

const PATH = /^\/(id|profiles)\/[^/]+\/inventory\/?$/;
const ITEMS = '753_6_'; // Steam community items: cards, backgrounds, emoticons.
const CHECK_MS = 700;
const STYLE = `
#sf-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;margin:0 0 12px;padding:10px 12px;border-radius:6px;background:#0000004d;color:#c6d4df;font-size:13px;line-height:18px}
#sf-bar .sf-text{flex:1 1 180px;min-width:0}
#sf-bar b{color:#fff;font-weight:600}
#sf-bar small{display:block;color:#8f98a0;font-size:12px}
#sf-bar button{padding:6px 14px;border:0;border-radius:4px;background:#ffffff1f;color:#fff;font:inherit;cursor:pointer}
#sf-bar button:hover{background:#ffffff38}
#sf-bar button.sf-main{background:var(--gd-accent,#1a9fff);color:#fff;text-shadow:0 1px 2px #0009}
#sf-tools{display:flex;gap:8px;width:100%}
#sf-tools input{flex:1;min-width:0;padding:6px 10px;border:1px solid #ffffff26;border-radius:4px;background:#0000004d;color:#fff;font:inherit}
#sf-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:10px;margin-bottom:16px}
#sf-grid button{display:block;box-sizing:border-box;min-width:0;padding:6px;border:1px solid #ffffff1a;border-radius:6px;background:#0000004d;color:#c6d4df;font:12px/16px Arial,sans-serif;text-align:left;cursor:pointer}
#sf-grid button:hover{background:#ffffff1a}
#sf-grid button[aria-pressed=true]{border-color:var(--gd-accent,#66c0f4);background:#ffffff1f}
#sf-grid img{display:block;width:100%;height:92px;object-fit:contain;margin-bottom:5px}
#sf-grid span{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#sf-grid .sf-name{color:#fff}
#sf-grid .sf-count{color:#a3cf06;font-weight:bold}
.sf-mark{position:absolute;left:3px;top:3px;z-index:2;padding:0 5px;border-radius:3px;background:#5c7e10;color:#fff;font:bold 10px/15px Arial,sans-serif;pointer-events:none}
.sf-spares #inventories,.sf-spares #inventory_pagecontrols{display:none!important}
#sf-bar [hidden],#sf-grid[hidden]{display:none!important}`;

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
	let marked = new Set<string>();
	let shownFor: unknown;

	const style = el('style', '', STYLE);
	const bar = el('div');
	bar.id = 'sf-bar';
	const text = el('div', 'sf-text');
	const toggle = el('button', 'sf-main');
	const checkButton = el('button');
	const tools = el('div');
	tools.id = 'sf-tools';
	const search = el('input');
	search.type = 'search';
	search.placeholder = 'Search spares by item or game';
	const sortButton = el('button');
	tools.append(search, sortButton);
	bar.append(text, toggle, checkButton, tools);
	const grid = el('div');
	grid.id = 'sf-grid';
	inventories.before(style, bar, grid);

	const items = () => state.result?.items ?? [];
	const showing = () => document.body.classList.contains('sf-spares');

	function tile(item: Surplus): HTMLElement {
		const button = el('button');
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
		let next = 0;
		button.onclick = () => {
			chosen = item.classid;
			for (const other of grid.children) other.setAttribute('aria-pressed', String(other === button));
			// Steam's page follows its own item links, so this selects the item in the panel beside the list.
			location.hash = `#${ITEMS}${item.copies[next++ % item.copies.length]}`;
		};
		return button;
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
		const detail = progress ?? problem ?? note ?? (result ? `Checked ${new Date(result.date).toLocaleString()}. Check again after you sell or trade.` : 'Cards, backgrounds and emoticons you have more than once.');
		text.replaceChildren(title, el('small', '', detail));
		toggle.hidden = !items().length;
		toggle.textContent = showing() ? 'Show everything' : 'Show only spares';
		checkButton.textContent = progress ? 'Cancel' : result ? 'Check again' : 'Check my inventory';
		tools.hidden = grid.hidden = !showing();
		sortButton.textContent = sort === 'spare' ? 'Sorted by most spares' : 'Sorted by game';
		if (shownFor !== result?.date) {
			shownFor = result?.date;
			marked = new Set(items().flatMap((item) => item.copies));
			for (const mark of document.querySelectorAll('.sf-mark')) mark.remove();
			drawGrid();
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
		} catch (error) {
			console.warn('[Surplus Finder] The plugin did not answer:', String(error));
		} finally {
			busy = false;
		}
	}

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
	draw();
	show(first.open);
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
