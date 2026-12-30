import { definePlugin } from 'millennium';
import { Page } from './Page';

const BroomIcon = () => (
	<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
		<path d="M20.7 2 14 8.7l-1-1-1.8 1.8 3.3 3.3L16.300 11l-1-1L22 3.300zM10 10.500C7 11 5 12.500 2 13c.5 4 3.500 7.500 8 9 1.500-2 3-4.500 3.500-8z" />
	</svg>
);

export default definePlugin(() => ({
	icon: <BroomIcon />,
	content: <Page />,
}));
