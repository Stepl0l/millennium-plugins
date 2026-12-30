import { findClassModule } from 'millennium';

const w = window as any;
const ID = 'plugins-tab-button';
const CHECK_MS = 1000;
let selected = false;
let update = () => {};

/** Called by the page, so the tab is lit only while the page is open. */
export function setSelected(on: boolean): void {
	selected = on;
	update();
}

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

/** The class names every element has. This leaves out the ones for a selected or open tab. */
const shared = (elements: Element[]) => [...(elements[0]?.classList ?? [])].filter((name) => elements.every((one) => one.classList.contains(name)));

function createTab(doc: Document, onOpen: () => void): HTMLElement {
	const tab = doc.createElement('div');
	tab.id = ID;
	const button = doc.createElement('div');
	button.textContent = 'Plugins';
	button.tabIndex = 0;
	button.setAttribute('role', 'button');
	button.onclick = onOpen;
	button.onkeydown = (event) => {
		if (event.key !== 'Enter' && event.key !== ' ') return;
		event.preventDefault();
		onOpen();
	};
	tab.append(button);
	return tab;
}

/** Keeps a Plugins tab after Steam's own tabs, dressed in the same class names so themes style it too. */
export function mountTab(onOpen: () => void): () => void {
	let css: Record<string, string> | undefined;
	update = () => {
		css ??= findClassModule((m: any) => m.SuperNavMenu && m.MenuButton) as any;
		if (typeof css?.SuperNavMenu !== 'string') return;
		for (const doc of documents()) {
			const tabs = [...doc.getElementsByClassName(css.SuperNavMenu)].filter((one) => one.id !== ID && one.firstElementChild);
			const last = tabs.at(-1);
			if (!last) continue;
			const tab = doc.getElementById(ID) ?? createTab(doc, onOpen);
			if (last.nextElementSibling !== tab) last.after(tab);
			const names = shared(tabs);
			if (selected) names.push(css.Selected ?? 'Selected', 'Selected');
			const look = names.join(' ');
			const buttonLook = shared(tabs.map((one) => one.firstElementChild!)).join(' ');
			if (tab.className !== look) tab.className = look;
			if (tab.firstElementChild!.className !== buttonLook) tab.firstElementChild!.className = buttonLook;
		}
	};
	const timer = setInterval(update, CHECK_MS);
	update();
	return () => {
		clearInterval(timer);
		update = () => {};
		for (const doc of documents()) doc.getElementById(ID)?.remove();
	};
}
