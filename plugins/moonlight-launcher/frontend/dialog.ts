import { showModal } from 'millennium';
import type { ReactNode } from 'react';
import { notify } from './message';

/** Opens a dialog over the Steam window that `anchor` is in. Steam needs that window; given an element, it throws. */
export function openDialog(dialog: ReactNode, anchor: HTMLElement, title: string, width: number, height: number): void {
	try {
		showModal(dialog, anchor.ownerDocument.defaultView ?? undefined, {
			strTitle: title,
			popupWidth: width,
			popupHeight: height,
			bHideMainWindowForPopouts: false,
		});
	} catch (error) {
		console.error('[Moonlight Launcher] Could not open a dialog:', String(error));
		notify(title, "Steam couldn't open this window");
	}
}
