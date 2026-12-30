import { findClassModule } from 'millennium';
import { currentAppId, diskSpace, steamDocuments } from './steam';

const BUTTON_ID = 'game-toolkit-button';
const DISK_ID = 'game-toolkit-disk';
const CHECK_MS = 500;
const FOLDER_PATH = 'M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z';
const STYLE = `
/* Always first: the number of stats after it differs from game to game. */
#${BUTTON_ID} { cursor: pointer; order: -1; }
#${DISK_ID} { order: -1; }
#${DISK_ID}.gt-hidden { display: none !important; }
#${BUTTON_ID} .gt-icon { width: 30px; height: 30px; margin: 3px; flex: none; }
#${BUTTON_ID} svg { width: 26px; height: 26px; margin: 2px; display: block; }
/* Follow the accent colour of Glass Dusk or Graphite, else use Steam blue. */
#${BUTTON_ID} svg, #${BUTTON_ID} .gt-label { color: var(--gd-accent, var(--gr-accent-text, #66c0f4)) !important; transition: color .15s; }
#${BUTTON_ID}:hover svg, #${BUTTON_ID}:hover .gt-label, #${BUTTON_ID}:hover .gt-value,
#${BUTTON_ID}:focus-visible svg, #${BUTTON_ID}:focus-visible .gt-label { color: #fff !important; }
#${BUTTON_ID}.gt-compact { padding-inline-end: 0; margin-inline-end: 0; }
[data-gt-tight] > :not(#${BUTTON_ID}) { margin-inline: 0 !important; }
#${BUTTON_ID}.gt-compact .gt-text { display: none; }
`;

type Classes = Record<string, string>;
let classes: Classes | undefined;

function playBarClasses(): Classes | undefined {
	classes ??= findClassModule((m: any) => m.GameStatsSection && m.PlayBarLabel) as Classes | undefined;
	return classes;
}

function createButton(doc: Document, css: Classes, onOpen: (appId: number, target: HTMLElement) => void) {
	const button = doc.createElement('div');
	button.id = BUTTON_ID;
	button.className = css.GameStat ?? '';
	button.tabIndex = 0;
	button.title = 'Open game folders';
	button.setAttribute('role', 'button');

	const style = doc.createElement('style');
	style.textContent = STYLE;
	const icon = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
	icon.setAttribute('viewBox', '0 0 24 24');
	const shape = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
	shape.setAttribute('fill', 'currentColor');
	shape.setAttribute('d', FOLDER_PATH);
	icon.appendChild(shape);
	const iconBox = doc.createElement('div');
	iconBox.className = 'gt-icon';
	iconBox.appendChild(icon);

	const text = doc.createElement('div');
	text.className = `${css.GameStatRight ?? ''} gt-text`;
	for (const [name, own, value] of [
		['PlayBarLabel', 'gt-label', 'TOOLKIT'],
		['PlayBarDetailLabel', 'gt-value', 'Folders ▾'],
	]) {
		const line = doc.createElement('div');
		line.className = `${css[name] ?? ''} ${own}`;
		// The text's own box: the elements around it stretch to the height of the bar.
		const words = doc.createElement('span');
		words.textContent = value;
		line.appendChild(words);
		text.appendChild(line);
	}
	button.append(style, iconBox, text);

	const open = (event: Event) => {
		event.preventDefault();
		event.stopPropagation();
		// Read at click time: Steam can reuse the bar when switching games.
		const appId = currentAppId();
		if (appId) onOpen(appId, button.classList.contains('gt-compact') ? iconBox : (text.lastElementChild!.firstElementChild as HTMLElement));
	};
	button.addEventListener('click', open);
	button.addEventListener('keydown', (event) => {
		if (event.key === 'Enter' || event.key === ' ') open(event);
	});
	return button;
}

function createDisk(doc: Document, css: Classes): HTMLElement {
	const disk = doc.createElement('div');
	disk.id = DISK_ID;
	disk.className = css.GameStat ?? '';
	const text = doc.createElement('div');
	text.className = css.GameStatRight ?? '';
	const label = doc.createElement('div');
	label.className = css.PlayBarLabel ?? '';
	label.textContent = 'SIZE';
	const value = doc.createElement('div');
	value.className = `${css.PlayBarDetailLabel ?? ''} gt-size`;
	text.append(label, value);
	disk.append(text);
	return disk;
}

/** Shows the game's size after the button, or nothing if it isn't installed. */
function showDisk(doc: Document, css: Classes, button: HTMLElement): void {
	const size = diskSpace(currentAppId() ?? 0);
	let disk = doc.getElementById(DISK_ID);
	if (size && disk?.previousElementSibling !== button) {
		disk?.remove();
		disk = createDisk(doc, css);
		button.after(disk);
	}
	if (!size) disk?.remove();
	else if (disk!.dataset.size !== size) {
		disk!.dataset.size = size;
		disk!.querySelector('.gt-size')!.textContent = size;
	}
	// Still readable here when the bar is too narrow for it.
	const title = size ? `Open game folders (${size} on disk)` : 'Open game folders';
	if (button.title !== title) button.title = title;
}

function wraps(row: HTMLElement): boolean {
	const tops = Array.from(row.children, (child) => child as HTMLElement)
		.filter((child) => child.offsetHeight > 0)
		.map((child) => child.offsetTop);
	return Math.max(...tops) - Math.min(...tops) > 10;
}

/**
 * Steam shows one line of stats and clips whatever wraps below it, so shrink to
 * just the icon when the full button would not fit, and drop the disk space last.
 */
function fit(row: HTMLElement, button: HTMLElement): void {
	const others = Array.from(row.children).filter((child) => child !== button && child.id !== DISK_ID) as HTMLElement[];
	const disk = row.querySelector<HTMLElement>(`#${DISK_ID}`);
	const space = [row.clientWidth, disk?.dataset.size, ...others.map((child) => child.offsetWidth)].join();
	if (button.dataset.space === space) return;
	button.dataset.space = space;

	const shrink = () => {
		delete row.dataset.gtTight;
		button.classList.remove('gt-compact');
		if (!wraps(row)) return true;
		button.classList.add('gt-compact');
		if (!wraps(row)) return true;
		// Still too wide: close the gaps between stats as well.
		row.dataset.gtTight = '';
		return !wraps(row);
	};
	disk?.classList.remove('gt-hidden');
	if (shrink() || !disk) return;
	disk.classList.add('gt-hidden');
	shrink();
}

/** Keeps the button on the current game's play bar. Returns a function that removes it. */
export function mountButton(onOpen: (appId: number, target: HTMLElement) => void): () => void {
	const remove = (button: HTMLElement | null) => {
		button?.ownerDocument.getElementById(DISK_ID)?.remove();
		if (button?.parentElement) delete button.parentElement.dataset.gtTight;
		button?.remove();
	};
	const removeAll = () => steamDocuments().forEach((doc) => remove(doc.getElementById(BUTTON_ID)));

	const check = () => {
		if (!currentAppId()) return removeAll();
		const css = playBarClasses();
		if (!css) return;
		for (const doc of steamDocuments()) {
			const rows = doc.getElementsByClassName(css.GameStatsSection);
			const row = rows[rows.length - 1] as HTMLElement | undefined;
			if (!row) continue;
			const existing = doc.getElementById(BUTTON_ID);
			if (existing?.parentElement === row) {
				showDisk(doc, css, existing);
				return fit(row, existing);
			}
			remove(existing);
			const button = createButton(doc, css, onOpen);
			row.appendChild(button);
			showDisk(doc, css, button);
			fit(row, button);
			return;
		}
	};

	const timer = setInterval(check, CHECK_MS);
	check();
	return () => {
		clearInterval(timer);
		removeAll();
	};
}
