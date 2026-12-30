import { readLaunchOptions, writeLaunchOptions } from './steam';

export interface Profile {
	name: string;
	options: string;
}

export type Outcome = 'ok' | 'unread' | 'unsaved' | 'unconfirmed';

const same = (a: string, b: string) => a.trim() === b.trim();

export const findActive = (profiles: Profile[], options: string) => profiles.find((profile) => same(profile.options, options));

export async function loadProfiles(appId: number): Promise<Profile[]> {
	const reply: any = await backend.get_launch_profiles(appId);
	const { code, profiles } = typeof reply === 'string' ? JSON.parse(reply) : reply;
	if (code !== 'ok') throw new Error(code);
	return profiles ?? [];
}

export async function saveProfiles(appId: number, profiles: Profile[]): Promise<boolean> {
	const reply: any = await backend.set_launch_profiles(appId, JSON.stringify(profiles));
	return (typeof reply === 'string' ? JSON.parse(reply) : reply).code === 'ok';
}

export function uniqueName(name: string, profiles: Profile[]): string {
	const taken = new Set(profiles.map((profile) => profile.name.trim().toLowerCase()));
	let result = name;
	for (let n = 2; taken.has(result.toLowerCase()); n++) result = `${name} ${n}`;
	return result;
}

/** Switches a game's launch options, first saving any that are not in a profile yet. */
export async function switchTo(appId: number, options: string): Promise<{ outcome: Outcome; kept?: string }> {
	const current = await readLaunchOptions(appId);
	if (current === undefined) return { outcome: 'unread' };
	if (same(current, options)) return { outcome: 'ok' };

	let kept: string | undefined;
	if (current.trim()) {
		try {
			const profiles = await loadProfiles(appId);
			if (!findActive(profiles, current)) {
				kept = uniqueName('My options', profiles);
				if (!(await saveProfiles(appId, [...profiles, { name: kept, options: current }]))) return { outcome: 'unsaved' };
			}
		} catch {
			return { outcome: 'unsaved' };
		}
	}
	return { outcome: (await writeLaunchOptions(appId, options)) ? 'ok' : 'unconfirmed', kept };
}

/** What is wrong with a list being edited, if anything. */
export function problemWith(profiles: Profile[]): string | undefined {
	const names = new Set<string>();
	for (const { name, options } of profiles) {
		const key = name.trim().toLowerCase();
		if (!key) return 'Give every profile a name.';
		if (names.has(key)) return `Two profiles are called "${name.trim()}".`;
		if (name.trim().length > 60) return 'Keep names to 60 characters or fewer.';
		if (options.length > 1000) return `The launch options for "${name.trim()}" are too long.`;
		names.add(key);
	}
	return profiles.length > 30 ? 'A game can have up to 30 profiles.' : undefined;
}
