import { showModal } from 'millennium';
import type { ReactNode } from 'react';
import { notify } from './message';

/**
 * Opens a dialog over the Steam window that `anchor` is in. Steam needs that window; given an element, it throws.
 * Returns false, after telling the user, if it could not open.
 */
export function openDialog(dialog: ReactNode, anchor: HTMLElement, title: string, width: number, height: number): boolean {
	try {
		showModal(dialog, anchor.ownerDocument.defaultView ?? undefined, {
			strTitle: title,
			popupWidth: width,
			popupHeight: height,
			bHideMainWindowForPopouts: false,
		});
		return true;
	} catch (error) {
		console.error('[What Changed] Could not open a dialog:', String(error));
		notify(anchor.ownerDocument, title, "Steam couldn't open this window");
		return false;
	}
}
