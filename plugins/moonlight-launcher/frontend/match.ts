/** Lower case, without accents, trademark signs, spaces or punctuation. Letters of every language are kept. */
export function simplify(name: string): string {
	return name
		.replace(/[™®©]/g, '')
		.replace(/&/g, ' and ')
		.normalize('NFKD')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]/gu, '');
}

/** Moonlight prints "?" for letters it cannot write, so such an entry may be this name. */
function hides(entry: string, name: string): boolean {
	if (!entry.includes('?')) return false;
	const letters = Array.from(name);
	const shown = Array.from(entry);
	return letters.length === shown.length && shown.every((letter, i) => letter === letters[i] || (letter === '?' && letters[i].charCodeAt(0) > 127));
}

/** The name to ask Moonlight for, if the list surely has this game. Near misses such as a sequel never count. */
export function findMatch(name: string, apps: string[]): string | undefined {
	if (!name) return undefined;
	if (apps.includes(name)) return name;
	const wanted = simplify(name);
	const found = wanted ? apps.find((app) => simplify(app) === wanted) : undefined;
	return found ?? (apps.some((app) => hides(app, name)) ? name : undefined);
}

function pairs(text: string): Set<string> {
	const out = new Set<string>();
	for (let i = 0; i + 1 < text.length; i++) out.add(text.slice(i, i + 2));
	return out;
}

/** 0 to 1: how alike two names are, by the letter pairs they share. */
function likeness(a: string, b: string): number {
	const one = pairs(simplify(a));
	const two = pairs(simplify(b));
	const shared = [...one].filter((pair) => two.has(pair)).length;
	return one.size + two.size ? (2 * shared) / (one.size + two.size) : 0;
}

/** The list with the most similar names first, otherwise in the computer's own order. */
export function byLikeness(name: string, apps: string[]): string[] {
	const score = new Map(apps.map((app) => [app, likeness(name, app)]));
	return [...apps].sort((a, b) => {
		const [x, y] = [score.get(a)!, score.get(b)!];
		return Math.max(x, y) < 0.4 ? 0 : y - x;
	});
}

/** The entries every computer usually has, for when a game is not listed. */
export function fallbacks(apps: string[]): string[] {
	return [/^steam big picture$/i, /^desktop$/i].flatMap((wanted) => apps.find((app) => wanted.test(app.trim())) ?? []);
}
