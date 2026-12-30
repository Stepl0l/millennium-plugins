import { definePlugin, DialogButton, Navigation, routerHook } from 'millennium';
import { useEffect, useRef } from 'react';
import { mountShelf } from './shelf';
import { BOOKS_PATH, mountSidebarButton } from './sidebar';

const PATH = '/bookshelf';
const w = window as any;
const open = () => Navigation.Navigate(PATH);

const BooksIcon = () => (
	<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
		<path d={BOOKS_PATH} />
	</svg>
);

const ShelfPage = () => {
	const host = useRef<HTMLDivElement>(null);
	useEffect(() => mountShelf(host.current!), []);
	return <div ref={host} style={{ position: 'relative', width: '100%', height: '100%', flex: 1, minHeight: 0 }} />;
};

const Settings = () => (
	<div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '12px', padding: '4px 0' }}>
		<div>Open your shelf here, or with the books button beside Home in your library.</div>
		<DialogButton style={{ width: 'auto', padding: '0 20px' }} onClick={open}>
			Open Bookshelf
		</DialogButton>
	</div>
);

export default definePlugin(() => {
	// If Steam restarts the plugin without a page reload, clear the old parts first.
	w.__bookshelfUnmount?.();
	routerHook.addRoute(PATH, ShelfPage);
	const removeButton = mountSidebarButton(open);
	const unmount = () => {
		removeButton();
		routerHook.removeRoute(PATH);
	};
	w.__bookshelfUnmount = unmount;
	return { icon: <BooksIcon />, content: <Settings />, onDismount: unmount };
});
