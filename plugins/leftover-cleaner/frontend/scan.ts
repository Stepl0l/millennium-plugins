export type Kind = 'game' | 'shader' | 'workshop' | 'download';

export interface Item {
	id: number;
	kind: Kind;
	appid?: number;
	name: string;
	library: string;
	folder: string;
	modified: number;
	linked?: boolean;
	bytes?: number;
	files?: number;
	skipped?: number;
	done?: boolean;
	error?: string;
	removed?: boolean;
}

const w = window as any;

/** Millennium may hand back JSON text or an already parsed object. */
export function parse<T>(reply: unknown): T {
	const value = typeof reply === 'string' ? JSON.parse(reply) : reply;
	if (value?.error) throw new Error(value.error);
	return value as T;
}

export async function startScan(): Promise<{ scan: number; items: Item[]; problems: string[] }> {
	const reply = parse<{ scan: number; items?: Item[]; problems?: string[] }>(await backend.start_scan());
	return { scan: reply.scan, items: reply.items ?? [], problems: reply.problems ?? [] };
}

export async function measure(scan: number, id: number): Promise<Partial<Item>> {
	return parse<Partial<Item>>(await backend.measure_item(scan, id));
}

export const REFUSALS: Record<string, string> = {
	changed: 'Nothing was removed: this folder changed since the scan. Scan again first.',
	missing: 'Nothing was removed: the folder is no longer there. Scan again.',
	'too-big': 'Nothing was removed: this is too big for your Recycle Bin, so Windows would delete it permanently.',
	'bin-full': 'Nothing was removed: your Recycle Bin does not have room. Empty it, then try again.',
	'bin-off': 'Nothing was removed: the Recycle Bin is turned off for this drive.',
	'bin-unknown': "Nothing was removed: this drive's Recycle Bin could not be checked.",
	unsupported: 'Nothing was removed: this version of Millennium cannot use the Recycle Bin. Use Open and delete it yourself.',
	'in-use': 'Some or all of this could not be moved. Close anything using the folder, then scan again.',
	'not-confirmed': 'The folder is gone, but it could not be confirmed in the Recycle Bin. Please check there.',
};

/** Moves an item to the Recycle Bin. Returns why not, or undefined once it is there. */
export async function remove(scan: number, id: number): Promise<string | undefined> {
	const { code } = parse<{ code: string }>(await backend.remove_item(scan, id));
	return code === 'ok' ? undefined : REFUSALS[code] ?? 'Something went wrong. Open the folder to check it, then scan again.';
}

export function displayName(item: Pick<Item, 'name' | 'appid'>): string {
	if (!item.appid) return item.name;
	return w.appStore?.GetAppOverviewByAppID?.(item.appid)?.display_name || (/^\d+$/.test(item.name) ? `App ${item.appid}` : item.name);
}

export function openFolder(path: string): void {
	w.SteamClient.System.OpenLocalDirectoryInSystemExplorer(path);
}

export function formatBytes(bytes: number): string {
	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	let unit = 0;
	while (bytes >= 1024 && unit < units.length - 1) {
		bytes /= 1024;
		unit++;
	}
	return `${bytes.toFixed(unit > 1 && bytes < 100 ? 1 : 0)} ${units[unit]}`;
}
