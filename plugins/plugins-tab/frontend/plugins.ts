import type { ReactNode } from 'react';

const w = window as any;
const LAST = 'plugins-tab.last';
// Names that can't be worked out from the id.
const NAMES: Record<string, string> = { 'playercount-badge': 'Player Count Badge', 'whats-changed': "What Changed" };

export interface PluginPage {
	id: string;
	name: string;
	icon?: ReactNode;
	content: ReactNode;
}

/** "local.surplus-finder" becomes "Surplus Finder". */
export function nameOf(id: string): string {
	const short = id.split('.').at(-1)!;
	return NAMES[short] ?? short.replace(/[-_]+/g, ' ').trim().replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());
}

/** Millennium keeps the page of every running plugin that has one here, for its own side panel. */
export function pluginPages(): PluginPage[] {
	const pages: Record<string, any> = w.MILLENNIUM_SIDEBAR_NAVIGATION_PANELS ?? {};
	return Object.entries(pages)
		.filter(([, page]) => page?.content)
		.map(([id, page]) => ({ id, name: nameOf(id), icon: page.icon, content: page.content }))
		.sort((a, b) => a.name.localeCompare(b.name));
}

export const lastOpened = () => localStorage.getItem(LAST) ?? '';
export const remember = (id: string) => localStorage.setItem(LAST, id);
