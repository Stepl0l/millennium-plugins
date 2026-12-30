import { notify } from './message';
import { appName } from './steam';
import { findMatch } from './match';
import { needsRestart } from './version';

export interface State {
	/** Where Moonlight.exe is, if it was found. */
	program?: string;
	/** The file picked in the settings, even if it has since gone. */
	chosen?: string;
	host?: string;
	resolution?: string;
	fps?: number;
	bitrate?: number;
	apps: string[];
	listedAt?: number;
	matches: Record<number, string>;
}

export interface Reply {
	code: string;
	detail?: string;
}

export const DOWNLOAD_PAGE = 'https://moonlight-stream.org';
const POLL_MS = 700;
const WATCH_MS = 1500;
const WATCH_TIMES = 6;

/** Plain sentences for everything that can go wrong. */
export function explain(code: string, host = 'the gaming PC'): string {
	const texts: Record<string, string> = {
		'no-moonlight': 'Moonlight was not found on this PC. Install it, or choose Moonlight.exe in Settings.',
		'no-host': "Enter your gaming PC's name or address in Settings first.",
		'bad-host': "That doesn't look like a computer name or address. Use something like GAMING-PC or 192.168.1.20.",
		'bad-quality': "Those picture settings can't be used.",
		'not-moonlight': "That file isn't Moonlight.exe on a drive of this PC, so it wasn't used.",
		unreachable: `Couldn't reach ${host}. Check that it is on and awake, that Sunshine is running on it, and that both PCs are on the same network.`,
		'not-paired': `This PC isn't paired with ${host} yet. Choose Pair, then type the PIN it shows into Sunshine on the gaming PC.`,
		'old-moonlight': "This version of Moonlight can't list games. Update Moonlight and try again.",
		'list-failed': `Moonlight couldn't get the list of games from ${host}.`,
		'not-listed': `That name is no longer in the list from ${host}. Refresh the list and try again.`,
		'bad-name': "Names with quote marks can't be started from here. Rename the entry in Sunshine without them, then refresh the list.",
		'already-open': 'Moonlight is already open from the last time. Close it first.',
		'no-folder': "Windows didn't say where to keep the settings, so nothing was saved.",
		'not-saved': "The settings couldn't be saved.",
		restart: 'Moonlight Launcher needs a full restart: choose Steam > Exit, then open Steam again.',
	};
	return texts[code] ?? 'Something went wrong. Try again.';
}

export function describe(reply: Reply, host?: string): string {
	const text = explain(reply.code, host);
	return reply.detail && ['failed', 'list-failed'].includes(reply.code) ? `${text} (${reply.detail})` : text;
}

/** What loadState threw, or a plain failure for any other error. */
export function asReply(error: unknown): Reply {
	return typeof (error as Reply)?.code === 'string' ? (error as Reply) : { code: 'failed', detail: String(error) };
}

function parse(reply: unknown): any {
	return typeof reply === 'string' ? JSON.parse(reply) : reply;
}

/** Runs a backend action. Never throws; a silent or outdated backend gives "restart". */
async function ask(action: () => Promise<string>): Promise<Reply> {
	try {
		return parse(await action());
	} catch (error) {
		console.error('[Moonlight Launcher]', String(error));
		return { code: (await needsRestart()) ? 'restart' : 'failed' };
	}
}

/** Throws a Reply when the settings cannot be read. */
export async function loadState(): Promise<State> {
	if (await needsRestart()) throw { code: 'restart' } satisfies Reply;
	const raw = parse(await backend.get_state());
	if (raw.code !== 'ok') throw raw as Reply;
	const matches: Record<number, string> = {};
	for (const match of raw.matches ?? []) matches[match.appid] = match.name;
	return { ...raw, apps: raw.apps ?? [], listedAt: raw.listed_at, matches };
}

export const setHost = (host: string) => ask(() => backend.set_host(host));
export const setQuality = (quality: Pick<State, 'resolution' | 'fps' | 'bitrate'>) => ask(() => backend.set_quality(JSON.stringify(quality)));
export const chooseProgram = (path: string) => ask(() => backend.choose_program(path));
export const setMatch = (appId: number, name: string) => ask(() => backend.set_match(appId, name));
export const pair = () => ask(() => backend.pair());

let running: Promise<Reply> | undefined;

async function fetchList(): Promise<Reply> {
	let reply = await ask(() => backend.start_list());
	if (reply.code !== 'ok') return reply;
	do {
		await new Promise((done) => setTimeout(done, POLL_MS));
		reply = await ask(() => backend.poll_list());
	} while (reply.code === 'working');
	return reply;
}

/** Asks the gaming PC for its list. Takes up to a minute if it does not answer. */
export function refreshList(): Promise<Reply> {
	running ??= fetchList().finally(() => (running = undefined));
	return running;
}

/** The list entry to start for a game: the one the user chose while it is still listed, else a sure match. */
export function targetFor(state: State, appId: number): string | undefined {
	const chosen = state.matches[appId];
	const name = appName(appId);
	if (chosen && (state.apps.includes(chosen) || findMatch(chosen, state.apps) === chosen)) return chosen;
	return findMatch(name, state.apps);
}

export async function stream(name: string, host?: string): Promise<void> {
	const reply = await ask(() => backend.start_stream(name));
	if (reply.code !== 'ok') return notify("Moonlight didn't start", describe(reply, host));
	notify('Opening Moonlight', `Starting ${name} on ${host ?? 'the gaming PC'}…`);
	// Moonlight explains most problems in its own window. This is for when it closes without one.
	for (let i = 0; i < WATCH_TIMES; i++) {
		await new Promise((done) => setTimeout(done, WATCH_MS));
		const { code } = await ask(() => backend.check_stream());
		if (code === 'failed') return notify('Moonlight closed', 'It stopped straight away without starting the game. Open Moonlight yourself to see what is wrong.');
		if (code !== 'open') return;
	}
}
