// The few Steam client internals this plugin relies on, kept in one place because a Steam update may change them.
// Everything here only reads: the inventory, a game's badge levels, and the list of cards in a game's set.
import { findModuleExport } from 'millennium';
import { ChangedFormat, readPage, type Card, type Levels, type Page } from './inventory';
import { RequestMessage, ResponseMessage } from './wire';

const w = window as any;

/** Must match backend/main.lua and millennium.toml. */
export const VERSION = '0.3.0';

const APP = 753; // Steam's own items…
const CONTEXT = 6; // …of the community kind: cards, backgrounds, emoticons.
const PAGE_SIZE = 1000;
const REPLY_MS = 30_000;

/**
 * - `limited`: Steam asks to slow down
 * - `busy`: Steam had a problem, worth another try
 * - `unavailable`: this way of reading does not work here
 */
export type Problem = 'limited' | 'busy' | 'offline' | 'private' | 'changed' | 'unavailable' | 'restart' | 'signed-out';
export class SteamProblem extends Error {
	constructor(readonly kind: Problem, detail = '') {
		super(detail ? `${kind}: ${detail}` : kind);
	}
}

/** The signed-in user's Steam ID, or '' if nobody is signed in. */
export function steamId(): string {
	const id = w.App?.m_CurrentUser?.strSteamID;
	return /^7656119\d{10}$/.test(id ?? '') ? id : '';
}

export async function language(): Promise<string> {
	try {
		const name = await w.SteamClient.Settings.GetCurrentLanguage();
		return /^[a-z]+$/.test(name) ? name : 'english';
	} catch {
		return 'english';
	}
}

function late<T>(work: Promise<T>): Promise<T> {
	let timer: ReturnType<typeof setTimeout>;
	const limit = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new SteamProblem('busy', 'no reply')), REPLY_MS);
	});
	return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

/** Steam's own signed-in connection. The client makes the same calls through it. */
function connection(): any {
	const manager = w.App?.m_cm;
	const transport = manager?.GetServiceTransport?.();
	if (typeof transport?.SendMsg !== 'function') throw new SteamProblem('unavailable', 'no connection object');
	if (manager.logged_on === false) throw new SteamProblem('offline');
	return transport;
}

let playerService: any;
function badgeService(): any {
	playerService ??= findModuleExport((one: any) => typeof one?.GetGameBadgeLevels === 'function');
	if (!playerService) throw new SteamProblem('unavailable', 'no badge service');
	return playerService;
}

// Steam's result numbers.
function checkResult(reply: any): void {
	const result = reply?.GetEResult?.();
	if (result === 1) return;
	const kinds: Record<number, Problem> = { 3: 'offline', 10: 'busy', 15: 'private', 16: 'busy', 20: 'busy', 84: 'limited' };
	throw new SteamProblem(kinds[result] ?? 'unavailable', `result ${result}`);
}

/** Steam's envelope for a request. It is not shared directly, so take it from a badge request that is never sent. */
function envelope(): any {
	let message: any;
	const catcher = { SendMsg: (_name: string, one: any) => ((message = one), new Promise(() => {})) };
	badgeService().GetGameBadgeLevels(catcher, { appid: APP });
	const type = message?.constructor;
	if (typeof type?.InitFromObject !== 'function') throw new SteamProblem('unavailable', 'no message type');
	return type;
}

/** Reads one page through the client. Works for a private inventory too, because it is the user's own. */
export async function clientPage(id: string, lang: string, after: string): Promise<Page> {
	const transport = connection();
	const request = envelope().InitFromObject(RequestMessage, {
		steamid: id,
		appid: APP,
		contextid: CONTEXT,
		get_descriptions: true,
		language: lang,
		start_assetid: after || undefined,
		count: PAGE_SIZE,
	});
	const reply = await late<any>(
		transport.SendMsg('Econ.GetInventoryItemsWithDescriptions#1', request, ResponseMessage, { bConstMethod: true, ePrivilege: 2 }),
	);
	checkResult(reply);
	const fields = reply.Body().fields;
	// This format leaves out a count of zero.
	return readPage({ ...fields, total_inventory_count: fields.total_inventory_count ?? (fields.assets ? undefined : 0) });
}

/** Turns a reply from Steam's public address into a page. */
export function readPublicReply(reply: string): Page {
	const split = reply.indexOf('\n');
	const status = split > 0 ? Number(reply.slice(0, split)) : NaN;
	if (status === 0) throw new SteamProblem('offline');
	if (status === 401 || status === 403) throw new SteamProblem('private');
	if (status === 429) throw new SteamProblem('limited');
	if (status >= 500) throw new SteamProblem('busy', `status ${status}`);
	if (status !== 200) throw new ChangedFormat(`status ${status}`);
	let raw: any;
	try {
		raw = JSON.parse(reply.slice(split + 1));
	} catch {
		throw new ChangedFormat('the reply is cut off or not JSON');
	}
	if (raw && raw.success !== undefined && Number(raw.success) !== 1) throw new SteamProblem('busy', 'Steam reported a failure');
	return readPage(raw);
}

/** Reads one page from Steam's public address, without any sign-in. Only works if the inventory is public. */
export async function publicPage(id: string, lang: string, after: string): Promise<Page> {
	let reply: string;
	try {
		if (String(await backend.get_version()).replace(/"/g, '') !== VERSION) throw new Error('older backend');
		reply = String(await backend.get_public_page(id, lang, after));
	} catch (error) {
		throw new SteamProblem('restart', String(error));
	}
	return readPublicReply(reply);
}

/** The user's badge levels for one game. */
export async function badgeLevels(appid: number): Promise<Levels> {
	const reply = await late<any>(badgeService().GetGameBadgeLevels(connection(), { appid }));
	checkResult(reply);
	const badges = reply.Body().toObject().badges;
	if (!Array.isArray(badges)) throw new ChangedFormat('no badge list');
	const levels = { normal: 0, foil: 0 };
	for (const badge of badges) {
		if (badge.series !== 1) continue; // Series 1 is the trading card badge.
		const kind = badge.border_color ? 'foil' : 'normal';
		levels[kind] = Math.max(levels[kind], Number(badge.level) || 0);
	}
	return levels;
}

const CARDS_MS = 10_000;

/** The cards in one game's set, from the client's own badge store. It fetches them when asked and then keeps them. */
export async function cardList(appid: number): Promise<Card[]> {
	const store = w.badgeStore;
	if (typeof store?.GetBadgeData !== 'function') throw new SteamProblem('unavailable', 'no badge store');
	for (const end = Date.now() + CARDS_MS; Date.now() < end; await new Promise((done) => setTimeout(done, 200))) {
		const cards = store.GetBadgeData(appid)?.rgCards;
		if (!cards?.length) continue;
		return Array.from(cards, (card: any): Card => {
			const names = [card.strTitle, card.strName, String(card.strMarketHash ?? '').replace(/^\d+-/, '')].filter((name) => typeof name === 'string' && name);
			return { title: names[0] ?? '', names };
		});
	}
	throw new SteamProblem('unavailable', 'no card list');
}

export const imageUrl = (icon: string) => `https://steamcommunity.com/economy/image/${icon}/96fx96f`;

/** Opens Steam's own inventory page, at one item if given, and closes the side panel that would cover it. */
export function openInventory(from: Document, assetid = ''): void {
	openPage(from, `inventory/#${APP}_${CONTEXT}${assetid && `_${assetid}`}`);
}

/** Opens Steam's own page for a badge, where it can be crafted. */
export const openBadge = (from: Document, appid: number, foil: boolean) => openPage(from, `gamecards/${appid}/${foil ? '?border=1' : ''}`);

function openPage(from: Document, path: string): void {
	const url = `https://steamcommunity.com/profiles/${steamId()}/${path}`;
	const open = () => {
		if (typeof w.MainWindowBrowserManager?.ShowURL === 'function') w.MainWindowBrowserManager.ShowURL(url);
		else w.SteamClient.URL.ExecuteSteamURL(`steam://openurl/${url}`);
	};
	const panel = from.querySelector<HTMLElement>('.MillenniumDesktopSidebar_Overlay');
	if (!panel) return open();
	// Millennium keeps web pages hidden until its panel has finished closing.
	panel.click();
	setTimeout(open, 350);
}
