import { findClassModule } from 'millennium';

const w = window as any;
const ID = 'bookshelf-button';
const CHECK_MS = 1000;
const STYLE = `
#${ID}{order:1;flex:none;align-self:stretch;display:flex;align-items:center;justify-content:center;width:36px;min-height:32px;margin:0 0 0 4px;padding:0;border:0;border-radius:2px;background:#3d445066;color:#b8bcbf;cursor:pointer}
#${ID}:hover{background:#3d4450;color:#fff}
#${ID}:focus-visible{outline:2px solid var(--gd-accent,var(--gr-accent-text,#1a9fff))}
#${ID} svg{width:18px;height:18px;pointer-events:none}`;
export const BOOKS_PATH = 'M3 4h4v14H3zM8 6h3v12H8zM12.200 5.900l3.900-1 3.400 12.700-3.900 1zM2 19.500h20V21H2z';

function documents(): Document[] {
	const docs = [document];
	for (const popup of w.g_PopupManager?.GetPopups?.() ?? []) {
		try {
			const doc = popup?.window?.document;
			if (doc && !docs.includes(doc)) docs.push(doc);
		} catch {
			// A window that is closing can refuse access.
		}
	}
	return docs;
}

function createButton(doc: Document, onOpen: () => void): HTMLElement {
	const button = doc.createElement('button');
	button.id = ID;
	button.type = 'button';
	button.title = 'Bookshelf';
	button.setAttribute('aria-label', 'Open Bookshelf');
	const style = doc.createElement('style');
	style.textContent = STYLE;
	const icon = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
	icon.setAttribute('viewBox', '0 0 24 24');
	icon.setAttribute('fill', 'currentColor');
	const shape = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
	shape.setAttribute('d', BOOKS_PATH);
	icon.append(shape);
	button.append(style, icon);
	button.onclick = onOpen;
	return button;
}

/** Keeps a button beside Home and Collections in the library's left column. */
export function mountSidebarButton(onOpen: () => void): () => void {
	let css: Record<string, string> | undefined;
	const check = () => {
		css ??= findClassModule((m: any) => m.GameListHomeAndSearch && m.CollectionsButton) as any;
		if (!css) return;
		for (const doc of documents())
			for (const row of doc.getElementsByClassName(css.GameListHomeAndSearch))
				if (!row.querySelector(`#${ID}`)) row.append(createButton(doc, onOpen));
	};
	const timer = setInterval(check, CHECK_MS);
	check();
	return () => {
		clearInterval(timer);
		for (const doc of documents()) for (const button of doc.querySelectorAll(`#${ID}`)) button.remove();
	};
}
