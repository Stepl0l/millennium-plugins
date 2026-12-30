import { steamDocuments } from './steam';

// Millennium's own pop-up messages do not appear in desktop Steam, so draw a small one here.
export const ID = 'achievement-alert-message';
const RETRY_MS = 10000;
const MIN_WIDTH = 600; // Smaller windows are menus or the friends list.
const STYLE: Partial<CSSStyleDeclaration> = {
	position: 'fixed',
	right: '20px',
	bottom: '56px',
	zIndex: '9999',
	width: '320px',
	boxSizing: 'border-box',
	padding: '12px 36px 12px 16px',
	borderRadius: '6px',
	borderLeft: '3px solid var(--gd-accent, var(--gr-accent-text, #66c0f4))',
	background: '#23262e',
	boxShadow: '0 6px 24px rgba(0, 0, 0, .6)',
	color: '#dcdedf',
	fontSize: '13px',
	lineHeight: '18px',
	cursor: 'pointer',
};

let timer: number | undefined;

function mainDocument(): Document | undefined {
	const width = (doc: Document) => (doc.hidden ? 0 : (doc.defaultView?.innerWidth ?? 0));
	const size = (doc: Document) => width(doc) * (doc.defaultView?.innerHeight ?? 0);
	return steamDocuments()
		.filter((doc) => width(doc) >= MIN_WIDTH)
		.sort((a, b) => size(b) - size(a))[0];
}

export function clearMessage(): void {
	window.clearTimeout(timer);
	steamDocuments().forEach((doc) => doc.getElementById(ID)?.remove());
}

/** Shows a message in the corner of the Steam window until it is clicked. Waits if Steam is closed to the tray. */
export function notify(title: string, body: string, onClick: () => void): void {
	clearMessage();
	const doc = mainDocument();
	if (!doc) {
		timer = window.setTimeout(() => notify(title, body, onClick), RETRY_MS);
		return;
	}
	const box = doc.createElement('div');
	box.id = ID;
	box.setAttribute('role', 'status');
	Object.assign(box.style, STYLE);
	const heading = doc.createElement('div');
	heading.textContent = title;
	Object.assign(heading.style, { color: '#fff', fontWeight: '600', marginBottom: '2px' });
	const text = doc.createElement('div');
	text.textContent = body;
	const close = doc.createElement('button');
	close.textContent = '×';
	close.setAttribute('aria-label', 'Close');
	Object.assign(close.style, {
		position: 'absolute',
		top: '6px',
		right: '6px',
		width: '26px',
		height: '26px',
		padding: '0',
		border: '0',
		background: 'transparent',
		color: '#8f98a0',
		fontSize: '18px',
		cursor: 'pointer',
	});
	close.addEventListener('click', (event) => {
		event.stopPropagation();
		clearMessage();
	});
	box.append(heading, text, close);
	box.addEventListener('click', () => {
		clearMessage();
		onClick();
	});
	doc.body.appendChild(box);
}
