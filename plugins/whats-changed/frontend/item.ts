// The small item in the row of stats on a game's page.
import { findClassModule } from 'millennium';
import { countText, Missed } from './missed';
import { steamDocuments } from './steam';

const ITEM_ID = 'whats-changed-item';
const TOOLKIT_ID = 'game-toolkit-button';
const ICON_PATH = 'M5 3h14v18H5zM8 7v2h8V7zm0 4v2h8v-2zm0 4v2h5v-2z';
/** From full, to a picture and a number, to hidden. */
const SIZES = ['full', 'compact', 'hidden'];
const CHECKS_BEFORE_SHRINKING = 3;
const STYLE = `
#${ITEM_ID} { cursor: pointer; }
#${ITEM_ID} .wc-icon { width: 30px; height: 30px; margin: 3px; flex: none; }
#${ITEM_ID} svg { width: 26px; height: 26px; margin: 2px; display: block; }
/* Follow the accent colour of Glass Dusk or Graphite, else use Steam blue. */
#${ITEM_ID} svg, #${ITEM_ID} .wc-label { color: var(--gd-accent, var(--gr-accent-text, #66c0f4)) !important; transition: color .15s; }
#${ITEM_ID} .wc-value { white-space: nowrap; }
#${ITEM_ID}:hover svg, #${ITEM_ID}:hover .wc-label, #${ITEM_ID}:hover .wc-value,
#${ITEM_ID}:focus-visible svg, #${ITEM_ID}:focus-visible .wc-label { color: #fff !important; }
#${ITEM_ID} .wc-number { display: none; align-self: center; color: #dcdedf; font-size: 13px; }
#${ITEM_ID}[data-size=compact] { padding-inline-end: 0; margin-inline-end: 0; }
#${ITEM_ID}[data-size=compact] .wc-text { display: none; }
#${ITEM_ID}[data-size=compact] .wc-number { display: block; }
#${ITEM_ID}[data-size=hidden] { display: none; }
`;

type Classes = Record<string, string>;
let classes: Classes | undefined;

function playBarClasses(): Classes | undefined {
	classes ??= findClassModule((m: any) => m.GameStatsSection && m.PlayBarLabel) as Classes | undefined;
	return classes;
}

const dateText = (time: number) => new Date(time * 1000).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });

function createItem(doc: Document, css: Classes, missed: Missed, onOpen: (target: HTMLElement) => void): HTMLElement {
	const make = (className: string, text = '') => {
		const element = doc.createElement('div');
		element.className = className;
		element.textContent = text;
		return element;
	};
	const total = countText(missed);
	const item = make(css.GameStat ?? '');
	item.id = ITEM_ID;
	item.tabIndex = 0;
	item.title = `${total} since you last played on ${dateText(missed.since)}`;
	item.setAttribute('role', 'button');
	item.setAttribute('aria-label', item.title);

	const style = doc.createElement('style');
	style.textContent = STYLE;
	const icon = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
	icon.setAttribute('viewBox', '0 0 24 24');
	const shape = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
	shape.setAttribute('fill', 'currentColor');
	shape.setAttribute('fill-rule', 'evenodd');
	shape.setAttribute('d', ICON_PATH);
	icon.appendChild(shape);
	const iconBox = make('wc-icon');
	iconBox.appendChild(icon);

	const text = make(`${css.GameStatRight ?? ''} wc-text`);
	text.append(make(`${css.PlayBarLabel ?? ''} wc-label`, 'SINCE YOU PLAYED'), make(`${css.PlayBarDetailLabel ?? ''} wc-value`, total));
	item.append(style, iconBox, make('wc-number', total.split(' ')[0]), text);

	const open = (event: Event) => {
		event.preventDefault();
		event.stopPropagation();
		onOpen(item);
	};
	item.addEventListener('click', open);
	item.addEventListener('keydown', (event) => {
		if (event.key === 'Enter' || event.key === ' ') open(event);
	});
	return item;
}

function wraps(row: HTMLElement): boolean {
	const tops = Array.from(row.children, (child) => child as HTMLElement)
		.filter((child) => child.offsetHeight > 0)
		.map((child) => child.offsetTop);
	return tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 10;
}

/**
 * Steam shows one line of stats and clips whatever wraps below it, so take less space when the line is too long.
 * Game Toolkit's button resizes itself to make room too. This never waits for or reacts to its size, only gives it
 * a moment, so the two cannot keep changing each other.
 */
export function fit(row: HTMLElement, item: HTMLElement): void {
	const space = () =>
		[row.clientWidth, ...Array.from(row.children, (child) => child as HTMLElement).flatMap((child) => (child === item || child.id === TOOLKIT_ID ? [] : child.offsetWidth))].join();
	const resize = (size: number) => {
		item.dataset.size = SIZES[size];
		item.dataset.wrapped = '0';
	};

	if (item.dataset.space !== space()) {
		resize(0);
		if (wraps(row)) resize(1);
	} else {
		const size = SIZES.indexOf(item.dataset.size ?? '');
		if (size === 2 || !wraps(row)) {
			item.dataset.wrapped = '0';
			return;
		}
		const wrapped = Number(item.dataset.wrapped) + 1;
		item.dataset.wrapped = String(wrapped);
		if (wrapped < CHECKS_BEFORE_SHRINKING) return;
		resize(size + 1);
	}
	item.dataset.space = space();
}

export function removeItem(): void {
	steamDocuments().forEach((doc) => doc.getElementById(ITEM_ID)?.remove());
}

/** Puts the item at the end of the open game's stats, or keeps it there. */
export function placeItem(missed: Missed, onOpen: (target: HTMLElement) => void): void {
	const css = playBarClasses();
	if (!css) return;
	for (const doc of steamDocuments()) {
		const rows = doc.getElementsByClassName(css.GameStatsSection);
		const row = rows[rows.length - 1] as HTMLElement | undefined;
		if (!row) continue;
		let item = doc.getElementById(ITEM_ID);
		if (item?.parentElement !== row) {
			item?.remove();
			item = createItem(doc, css, missed, onOpen);
			row.appendChild(item);
		}
		return fit(row, item);
	}
}
