import { steamDocuments } from './steam';

export const BUTTON_CLASS = 'moonlight-launcher-button';

// Millennium's own pop-up messages do not appear in desktop Steam, so draw a small one here.
const ID = 'moonlight-launcher-message';
const SHOW_MS = 9000;
const STYLE: Partial<CSSStyleDeclaration> = {
	position: 'fixed',
	right: '20px',
	bottom: '56px',
	zIndex: '9999',
	width: '320px',
	padding: '12px 16px',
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

function mainDocument(): Document {
	const docs = steamDocuments();
	const size = (doc: Document) => (doc.hidden ? 0 : (doc.defaultView?.innerWidth ?? 0) * (doc.defaultView?.innerHeight ?? 0));
	return docs.find((doc) => !doc.hidden && doc.querySelector(`.${BUTTON_CLASS}`)) ?? docs.sort((a, b) => size(b) - size(a))[0];
}

export function clearMessage(): void {
	window.clearTimeout(timer);
	steamDocuments().forEach((doc) => doc.getElementById(ID)?.remove());
}

/** Shows a message in the corner of the Steam window. Click to close; a new one replaces the last. */
export function notify(title: string, body: string): void {
	console.log(`[Moonlight Launcher] ${title}: ${body}`);
	clearMessage();
	const doc = mainDocument();
	const box = doc.createElement('div');
	box.id = ID;
	box.setAttribute('role', 'status');
	Object.assign(box.style, STYLE);
	const heading = doc.createElement('div');
	heading.textContent = title;
	Object.assign(heading.style, { color: '#fff', fontWeight: '600', marginBottom: '2px' });
	const text = doc.createElement('div');
	text.textContent = body;
	box.append(heading, text);
	box.addEventListener('click', clearMessage);
	doc.body.appendChild(box);
	timer = window.setTimeout(clearMessage, SHOW_MS);
}
