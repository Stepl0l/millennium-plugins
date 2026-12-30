import { expect, test } from 'bun:test';
import { type Engine, ENGINES, isOn, toggle } from '../frontend/launchOptions';

const all = (engine: Engine) => ENGINES[engine].choices;
const pick = (engine: Engine, name: string) => all(engine).find((c) => c.name === name)!;
const flip = (text: string, engine: Engine, name: string) => toggle(text, pick(engine, name), all(engine));
const on = (text: string, engine: Engine) => all(engine).filter((c) => isOn(text, c, all(engine))).map((c) => c.name);

test('every checkbox turns on and off again, in every engine', () => {
	for (const engine of Object.keys(ENGINES) as Engine[])
		for (const choice of all(engine))
			for (const start of ['', '-mine 5', 'tool.exe "a b" %command% -mine']) {
				const added = toggle(start, choice, all(engine));
				expect(on(added, engine)).toEqual([choice.name]);
				expect(toggle(added, choice, all(engine))).toBe(start);
			}
});
test('only one window mode and one graphics choice', () => {
	const text = flip(flip('-novid', 'source', 'Windowed'), 'source', 'Borderless window');
	expect(text).toBe('-novid -windowed -noborder');
	expect(flip(text, 'source', 'Windowed')).toBe('-novid -windowed');
	expect(flip('-force-d3d11 -screen-fullscreen 0 -popupwindow', 'unity', 'Vulkan')).toBe('-screen-fullscreen 0 -popupwindow -force-vulkan');
	expect(flip('-screen-fullscreen 0 -popupwindow', 'unity', 'Exclusive fullscreen')).toBe('-window-mode exclusive');
});
test('other options keep their place and spelling', () => {
	expect(flip('+exec "my cfg" -DX11 -Name "-windowed x"', 'source2', 'Vulkan')).toBe('+exec "my cfg" -Name "-windowed x" -vulkan');
	expect(flip('-screen-fullscreen 1 -mine', 'unity', 'Windowed')).toBe('-mine -screen-fullscreen 0');
	expect(on('-sw -dxlevel 95', 'source')).toEqual(['Windowed']);
	expect(on('-novidx -consoles', 'source')).toEqual([]);
});
test('options of a program before %command% are left alone', () => {
	expect(on('wrap.exe -windowed %command%', 'unreal')).toEqual([]);
	expect(flip('wrap.exe -windowed %command%', 'unreal', 'Windowed')).toBe('wrap.exe -windowed %command% -windowed');
});
