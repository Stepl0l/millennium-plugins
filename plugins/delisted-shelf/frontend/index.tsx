import { definePlugin } from 'millennium';
import { cancel, load, statusOf } from './checker';
import { Page } from './Page';

const ShelfIcon = () => (
	<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
		<path d="M3 19h18v2H3zM5 4h3v13H5zM10 6h3v11h-3zM15.2 5.6l2.9-.8 3 11.4-2.9.8z" />
	</svg>
);

const w = window as any;

export default definePlugin(() => {
	load();
	// For other plugins, such as Bookshelf. Gives a Status from classify.ts, or "not-checked".
	const api = {
		status: (appid: number) => {
			load();
			return statusOf(appid);
		},
	};
	w.__delistedShelf = api;

	return {
		icon: <ShelfIcon />,
		content: <Page />,
		onDismount: () => {
			cancel();
			if (w.__delistedShelf === api) delete w.__delistedShelf;
		},
	};
});
