import { arrange, formatPlayed, formatSize, shelves, spineWidth, type Sort, type View } from './arrange';
import { Colors, loadCover, plainColor } from './colors';
import { install, openGamePage, play, readGames, type Game } from './library';
import { STYLE } from './style';

const ROW = 292;
const REFRESH_MS = 5000;
const SAVED = 'bookshelf.view';
const VIEWS: [View, string][] = [['spines', 'Spines'], ['covers', 'Covers']];
const SORTS: [Sort, string][] = [['last', 'Last played'], ['minutes', 'Most played'], ['size', 'Largest'], ['name', 'Name'], ['hue', 'Color']];

function saved(): { view: View; sort: Sort; installedOnly: boolean } {
	let data: any = {};
	try {
		data = JSON.parse(localStorage.getItem(SAVED) ?? '{}') ?? {};
	} catch {
		// Start with the defaults.
	}
	return {
		view: VIEWS.some(([id]) => id === data.view) ? data.view : 'spines',
		sort: SORTS.some(([id]) => id === data.sort) ? data.sort : 'last',
		installedOnly: data.installedOnly === true,
	};
}

/** Draws the bookshelf into `host` and returns a function that removes it. */
export function mountShelf(host: HTMLElement): () => void {
	const doc = host.ownerDocument;
	const view = doc.defaultView!;
	const colors = new Colors(doc);
	const state = { ...saved(), search: '' };
	let games = readGames();
	let rows: Game[][] = [];
	let picked: Game | undefined;
	const drawn = new Map<number, HTMLElement>();

	const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
		const node = doc.createElement(tag);
		if (className) node.className = className;
		if (text) node.textContent = text;
		return node;
	};
	const button = (label: string, className: string, onClick: () => void) => {
		const node = el('button', className, label);
		node.type = 'button';
		node.onclick = onClick;
		return node;
	};

	const root = el('div', 'bookshelf');
	const style = el('style');
	style.textContent = STYLE;
	const header = el('header');
	const search = el('input');
	search.type = 'search';
	search.placeholder = 'Search';
	search.setAttribute('aria-label', 'Search your games');
	const count = el('span', 'bs-count');
	count.setAttribute('role', 'status');
	const group = (label: string, options: [string, string][], choose: (id: any) => void) => {
		const box = el('div', 'bs-set');
		box.setAttribute('role', 'group');
		box.setAttribute('aria-label', label);
		box.append(el('span', '', label));
		for (const [id, text] of options) {
			const option = button(text, '', () => choose(id));
			option.dataset.id = id;
			box.append(option);
		}
		return box;
	};
	const change = (part: Partial<typeof state>) => {
		Object.assign(state, part);
		try {
			localStorage.setItem(SAVED, JSON.stringify({ view: state.view, sort: state.sort, installedOnly: state.installedOnly }));
		} catch {
			// The choice still applies until Steam closes.
		}
		scroller.scrollTop = 0;
		layout();
	};
	const viewSet = group('Show', VIEWS, (id) => change({ view: id }));
	const sortSet = group('Arrange by', SORTS, (id) => change({ sort: id }));
	const installedButton = button('Installed only', '', () => change({ installedOnly: !state.installedOnly }));
	search.oninput = () => change({ search: search.value });
	header.append(el('h1', '', 'Bookshelf'), count, search, installedButton, viewSet, sortSet);

	const scroller = el('div', 'bs-scroll');
	const wall = el('main');
	scroller.append(wall);
	const footer = el('footer');
	root.append(style, header, scroller, footer);
	host.append(root);

	const hueOf = (id: number) => (colors.get(id) ?? plainColor(id)).hue;

	function makeBox(game: Game): HTMLElement {
		const box = button('', `bs-box${picked?.id === game.id ? ' bs-open' : ''}`, () => {
			show();
			pick(game);
		});
		box.dataset.app = String(game.id);
		box.setAttribute('aria-label', game.name);
		box.style.setProperty('--w', `${spineWidth(game)}px`);
		box.style.setProperty('--c', (colors.get(game.id) ?? plainColor(game.id)).css);
		colors.request(game.id, game.covers, (color) => {
			// The shelf may have been drawn again since, so find the box that is there now.
			wall.querySelector<HTMLElement>(`[data-app="${game.id}"]`)?.style.setProperty('--c', color.css);
			progress();
		});
		const cover = el('span', 'bs-cover');
		cover.append(el('b', '', game.name));
		let asked = false;
		// In the spines view a cover is only needed once its box is pulled out.
		const show = () => {
			if (asked) return;
			asked = true;
			loadCover(doc, game.covers, (img) => {
				if (!img) return;
				img.alt = '';
				cover.replaceChildren(img);
			});
		};
		if (state.view === 'covers') show();
		else {
			const spine = el('span', 'bs-spine');
			spine.append(el('b', '', game.name));
			if (game.installed) spine.append(el('i'));
			box.append(spine);
			box.onpointerenter = box.onfocus = show;
			if (picked?.id === game.id) show();
		}
		box.append(cover);
		return box;
	}

	/** Only the shelves near the visible part exist, so thousands of games stay quick. */
	function draw(): void {
		const first = Math.max(0, Math.floor(scroller.scrollTop / ROW) - 1);
		const last = Math.min(rows.length - 1, Math.ceil((scroller.scrollTop + scroller.clientHeight) / ROW) + 1);
		for (const [index, row] of drawn) {
			if (index < first || index > last) {
				row.remove();
				drawn.delete(index);
			}
		}
		for (let index = first; index <= last; index++) {
			if (drawn.has(index)) continue;
			const row = el('div', 'bs-row');
			row.style.top = `${index * ROW}px`;
			row.append(...rows[index].map(makeBox));
			// Keep shelves in reading order for the Tab key.
			const after = [...drawn.keys()].filter((key) => key > index).sort((a, b) => a - b)[0];
			wall.insertBefore(row, after === undefined ? null : drawn.get(after)!);
			drawn.set(index, row);
		}
	}

	function layout(): void {
		const shown = arrange(games, state.sort, state.search, state.installedOnly, hueOf);
		// Room for the box that swings open, so it never leaves the shelf.
		rows = shelves(shown, state.view, wall.clientWidth - 36 - (state.view === 'spines' ? 125 : 0));
		drawn.clear();
		wall.className = `bs-${state.view}`;
		wall.style.height = `${rows.length * ROW}px`;
		wall.replaceChildren();
		if (!shown.length) {
			wall.append(el('p', 'bs-empty', games.length ? 'No games match. Try another search, or turn off "Installed only".' : 'Steam is still loading your games. They will appear here in a moment.'));
			wall.style.height = '';
		}
		for (const [set, value] of [[viewSet, state.view], [sortSet, state.sort]] as const)
			for (const option of set.querySelectorAll('button')) option.setAttribute('aria-pressed', String(option.dataset.id === value));
		installedButton.setAttribute('aria-pressed', String(state.installedOnly));
		count.dataset.text = `${shown.length.toLocaleString()} ${shown.length === 1 ? 'game' : 'games'}`;
		draw();
		if (state.sort === 'hue') for (const game of shown) colors.request(game.id, game.covers, progress);
		progress();
	}

	let sortWhenReady = false;
	/** Arranging by colour needs every cover, so say how far it is and sort again at the end. */
	function progress(): void {
		if (state.sort === 'hue' && colors.waiting) {
			sortWhenReady = true;
			count.textContent = `Reading cover colors, ${colors.waiting.toLocaleString()} to go`;
			// The last cover has no later callback if it can't be read.
			view.clearTimeout(settle);
			settle = view.setTimeout(progress, 500);
			return;
		}
		count.textContent = count.dataset.text ?? '';
		if (sortWhenReady && state.sort === 'hue') {
			sortWhenReady = false;
			layout();
		}
		sortWhenReady = false;
	}
	let settle = 0;

	function pick(game: Game): void {
		picked = game;
		for (const open of wall.querySelectorAll('.bs-open')) open.classList.remove('bs-open');
		wall.querySelector(`[data-app="${game.id}"]`)?.classList.add('bs-open');
		details();
	}

	function details(): void {
		footer.replaceChildren();
		if (!picked) {
			footer.append(el('p', '', 'Point at a game to pull it out, or click it for details. Thicker boxes are games you’ve played more. A green dot means it’s installed.'));
			return;
		}
		const game = picked;
		loadCover(doc, game.covers, (img) => {
			if (!img || picked !== game) return;
			img.alt = '';
			footer.prepend(img);
		});
		const words = el('div', 'bs-words');
		const last = game.last ? `, last played ${new Date(game.last * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}` : '';
		words.append(el('h2', '', game.name), el('p', '', formatPlayed(game.minutes) + last));
		const disk = el('div', 'bs-disk');
		if (!game.installed) disk.append(el('span', '', 'Not installed'));
		else if (game.size) disk.append(el('strong', '', formatSize(game.size)), el('span', '', 'on your disk'));
		else disk.append(el('span', '', game.shortcut ? 'Not a Steam game, size not known' : 'Size not known'));
		footer.append(
			words,
			disk,
			button('Open game page', 'bs-page', () => openGamePage(game)),
			game.installed ? button('Play', 'bs-play', () => play(game)) : button('Install', 'bs-play bs-get', () => install(game)),
		);
	}

	const signature = (list: Game[]) => list.map((game) => `${game.id}${game.installed ? 'i' : ''}${game.minutes}.${game.last}.${game.size}`).join();
	let current = signature(games);
	const timer = setInterval(() => {
		const fresh = readGames();
		const next = signature(fresh);
		if (next === current) return;
		current = next;
		games = fresh;
		picked = picked && games.find((game) => game.id === picked!.id);
		const top = scroller.scrollTop;
		layout();
		scroller.scrollTop = top;
		draw();
		details();
	}, REFRESH_MS);

	/** If Steam gives the page no height of its own, fill the window down to the bottom bar. */
	const fill = () => {
		host.style.minHeight = '';
		if (host.clientHeight < 200) host.style.minHeight = `${Math.max(300, view.innerHeight - host.getBoundingClientRect().top - 48)}px`;
	};
	fill();
	view.addEventListener('resize', fill);

	scroller.onscroll = draw;
	let width = 0;
	const resize = new (view as any).ResizeObserver(() => {
		if (wall.clientWidth !== width) {
			width = wall.clientWidth;
			layout();
		} else draw();
	});
	resize.observe(scroller);
	width = wall.clientWidth;
	layout();
	details();

	return () => {
		clearInterval(timer);
		view.clearTimeout(settle);
		resize.disconnect();
		view.removeEventListener('resize', fill);
		colors.stop();
		root.remove();
	};
}
