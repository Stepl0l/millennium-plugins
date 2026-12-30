import { definePlugin, Navigation, routerHook } from 'millennium';
import { Page } from './Page';
import { mountTab } from './tab';

const PATH = '/plugins-tab';
const w = window as any;

export default definePlugin(() => {
	// If Steam restarts the plugin without a page reload, clear the old parts first.
	w.__pluginsTabUnmount?.();
	routerHook.addRoute(PATH, Page);
	const removeTab = mountTab(() => Navigation.Navigate(PATH));
	const unmount = () => {
		removeTab();
		routerHook.removeRoute(PATH);
	};
	w.__pluginsTabUnmount = unmount;
	// No page of its own in Millennium's side panel: the tab is the way in.
	return { onDismount: unmount } as any;
});
