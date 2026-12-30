import { findClassModule } from 'millennium';
import { BUTTON_CLASS } from './message';
import { currentAppId, steamDocuments } from './steam';

const CHECK_MS = 500;
export const MOON_PATH = 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z';
const STYLE = `
.${BUTTON_CLASS} svg { width: 18px; height: 18px; flex: none; }
/* Follow the accent colour of Glass Dusk or Graphite, else use Steam blue. */
.${BUTTON_CLASS} svg path { fill: var(--gd-accent, var(--gr-accent-text, #66c0f4)); }
.${BUTTON_CLASS}:hover svg path, .${BUTTON_CLASS}:focus-visible svg path { fill: #fff; }
`;

type Classes = Record<string, string>;
let classes: Classes | undefined;

function playBarClasses(): Classes | undefined {
	classes ??= findClassModule((m: any) => m.AppButtonsContainer && m.MenuButton && m.PlayBarLabel) as Classes | undefined;
	return classes;
}

function createButton(doc: Document, css: Classes, onOpen: (appId: number, target: HTMLElement) => void): HTMLElement {
	const button = doc.createElement('div');
	button.className = `${css.MenuButton} ${BUTTON_CLASS}`;
	button.tabIndex = 0;
	button.title = 'Stream with Moonlight';
	button.setAttribute('role', 'button');
	button.setAttribute('aria-label', button.title);
	const style = doc.createElement('style');
	style.textContent = STYLE;
	const icon = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
	icon.setAttribute('viewBox', '0 0 24 24');
	const shape = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
	shape.setAttribute('d', MOON_PATH);
	icon.appendChild(shape);
	button.append(style, icon);

	const open = (event: Event) => {
		event.preventDefault();
		event.stopPropagation();
		// Read at click time: Steam can reuse the bar when switching games.
		const appId = currentAppId();
		if (appId) onOpen(appId, button);
	};
	button.addEventListener('click', open);
	button.addEventListener('keydown', (event) => {
		if (event.key === 'Enter' || event.key === ' ') open(event);
	});
	return button;
}

/**
 * Keeps a button with Steam's own round-cornered ones at the right of the play bar.
 * That group never wraps or clips, unlike the row of stats. Returns a function that removes it.
 */
export function mountButton(onOpen: (appId: number, target: HTMLElement) => void): () => void {
	const removeAll = () => steamDocuments().forEach((doc) => doc.querySelectorAll(`.${BUTTON_CLASS}`).forEach((button) => button.remove()));
	const check = () => {
		if (!currentAppId()) return removeAll();
		const css = playBarClasses();
		if (!css) return;
		for (const doc of steamDocuments()) {
			// The bar that appears while scrolling is a second copy.
			for (const group of Array.from(doc.getElementsByClassName(css.AppButtonsContainer))) {
				if (!group.querySelector(`.${BUTTON_CLASS}`)) group.prepend(createButton(doc, css, onOpen));
			}
		}
	};
	const timer = setInterval(check, CHECK_MS);
	check();
	return () => {
		clearInterval(timer);
		removeAll();
	};
}
