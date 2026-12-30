import { expect, test } from 'bun:test';
import { byLikeness, fallbacks, findMatch } from '../frontend/match';

const apps = ['Desktop', 'Steam Big Picture', 'portal 2', 'Hades II', 'Pokemon: Cafe', 'Tom Clancys Rainbow Six Siege', 'Sam and Max', '?? Game', 'Where?', '东京'];

test('finds the same game written a little differently', () => {
	expect(findMatch('Portal 2', apps)).toBe('portal 2');
	expect(findMatch('Pokémon™: Café®', apps)).toBe('Pokemon: Cafe');
	expect(findMatch("Tom Clancy's Rainbow Six® Siege", apps)).toBe('Tom Clancys Rainbow Six Siege');
	expect(findMatch('Sam & Max', apps)).toBe('Sam and Max');
	expect(findMatch('东京', apps)).toBe('东京');
});
test('asks for the real name when Moonlight shows question marks', () => expect(findMatch('東京 Game', apps)).toBe('東京 Game'));
test('never mistakes a sequel, a part of a name or an empty name for the game', () => {
	for (const name of ['Portal', 'Hades', 'Hades III', '', '™', '!!!', 'Wherex']) expect(findMatch(name, apps)).toBeUndefined();
});
test('similar names come first and the rest keep their order', () => {
	expect(byLikeness('Hades', apps)[0]).toBe('Hades II');
	expect(byLikeness('zzz', apps)).toEqual(apps);
});
test('fallbacks', () => {
	expect(fallbacks(apps)).toEqual(['Steam Big Picture', 'Desktop']);
	expect(fallbacks(['X'])).toEqual([]);
});
