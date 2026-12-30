import { definePlugin } from 'millennium';
import { cancel } from './scan';
import { Settings } from './Settings';

const CardsIcon = () => (
	<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
		<path d="M4 6h11a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zm4-4h12a1 1 0 0 1 1 1v15h-2V4H8z" />
	</svg>
);

export default definePlugin(() => ({
	icon: <CardsIcon />,
	content: <Settings />,
	onDismount: cancel,
}));
