import { formatBytes, parse, REFUSALS } from './scan';

export interface ShaderCache {
	id: number;
	kind: 'game' | 'driver';
	appid?: number;
	name: string;
	/** The Steam library it is in. Driver caches have none. */
	library?: string;
	folder: string;
	linked?: boolean;
	bytes?: number;
	files?: number;
	skipped?: number;
	done?: boolean;
	error?: string;
	/** What the last attempt to clear it did. */
	result?: string;
	clearedBytes?: number;
}

export interface ClearReply {
	code: string;
	files?: number;
	bytes?: number;
	busy_files?: number;
	busy_bytes?: number;
}

export async function startShaderScan(): Promise<{ scan: number; items: ShaderCache[]; problems: string[] }> {
	const reply = parse<{ scan: number; items?: ShaderCache[]; problems?: string[] }>(await backend.start_shader_scan());
	return { scan: reply.scan, items: reply.items ?? [], problems: reply.problems ?? [] };
}

export async function measureShaderCache(scan: number, id: number): Promise<Partial<ShaderCache>> {
	return parse<Partial<ShaderCache>>(await backend.measure_shader_cache(scan, id));
}

export async function clearShaderCache(scan: number, id: number): Promise<ClearReply> {
	return parse<ClearReply>(await backend.clear_shader_cache(scan, id));
}

const REASONS: Record<string, string> = {
	...REFUSALS,
	changed: 'Nothing was cleared: this cache is no longer where it was. Check again.',
	'game-running': 'Nothing was cleared: this game is running. Close it first.',
	'game-updating': 'Nothing was cleared: this game is updating or has an unfinished update. Let Steam finish it first.',
	'any-running': 'Nothing was cleared: a game is running, and all games share this cache. Close the game first.',
	'steam-unknown': 'Nothing was cleared: Steam did not say whether a game is running.',
	busy: 'Nothing was cleared: other programs are using these files right now. Close them, then try again.',
	links: 'Nothing was cleared: part of this folder is a link to somewhere else, or could not be read.',
	empty: 'There was nothing to clear.',
	failed: 'Something went wrong. Check again to see what is there.',
};

const count = (files: number) => `${files.toLocaleString()} ${files === 1 ? 'file' : 'files'}`;

/** Says what happened, using only what the backend confirmed. */
export function describeClear(reply: ClearReply): string {
	const { code, files = 0, bytes = 0, busy_files = 0, busy_bytes = 0 } = reply;
	const moved = `Moved ${formatBytes(bytes)} to the Recycle Bin.`;
	if (code === 'ok') {
		return busy_files ? `${moved} Left ${count(busy_files)} (${formatBytes(busy_bytes)}) that other programs are using.` : moved;
	}
	if (code === 'stopped') return `${moved} Then it had to stop because another program was using a file. Try again to clear the rest.`;
	if (code === 'not-confirmed') {
		return files
			? `Moved ${count(files)} (${formatBytes(bytes)}), but not everything could be confirmed in the Recycle Bin. Please check there.`
			: REASONS['not-confirmed'];
	}
	return REASONS[code] ?? REASONS.failed;
}
