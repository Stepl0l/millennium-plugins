// Launch options that are known to work, by game engine. Games ignore options they don't know.
// Sources: Unity's player arguments, Epic's command-line reference, Valve's developer wiki, PCGamingWiki's engine pages.

export type Engine = 'unity' | 'unreal' | 'source' | 'source2' | '';

export interface Choice {
	name: string;
	/** What is added to the launch options. */
	text: string;
	about: string;
	/** Only one choice of a group can be on. */
	group?: 'window' | 'graphics';
}

const GRAPHICS = 'Try this if the game crashes or stutters. If it then won\'t start, untick it.';
const graphics = (name: string, text: string): Choice => ({ name, text, about: GRAPHICS, group: 'graphics' });
const windowed = (text: string): Choice => ({ name: 'Windowed', text, about: 'Runs in a normal window.', group: 'window' });
const developerConsole: Choice = { name: 'Developer console', text: '-console', about: 'Turns on the console for typing commands.' };

export const ENGINES: Record<Engine, { name: string; note?: string; choices: Choice[] }> = {
	unity: {
		name: 'Unity',
		choices: [
			{ name: 'Borderless window', text: '-screen-fullscreen 0 -popupwindow', about: "A window without a frame. Set the game's resolution to match your screen to fill it.", group: 'window' },
			windowed('-screen-fullscreen 0'),
			{ name: 'Exclusive fullscreen', text: '-window-mode exclusive', about: 'For games that only offer borderless fullscreen.', group: 'window' },
			graphics('DirectX 11', '-force-d3d11'),
			graphics('DirectX 12', '-force-d3d12'),
			graphics('Vulkan', '-force-vulkan'),
		],
	},
	unreal: {
		name: 'Unreal Engine',
		note: "Unreal has no launch option for borderless. Look for Windowed Fullscreen or Borderless in the game's own video settings.",
		choices: [
			windowed('-windowed'),
			graphics('DirectX 11', '-dx11'),
			graphics('DirectX 12', '-dx12'),
			graphics('Vulkan', '-vulkan'),
			{ name: 'Skip the splash image', text: '-nosplash', about: 'Hides the small picture shown while the game loads. Intro videos still play.' },
		],
	},
	source: {
		name: 'Source',
		choices: [
			{ name: 'Borderless window', text: '-windowed -noborder', about: "A window without a frame. Set the game's resolution to match your screen to fill it.", group: 'window' },
			windowed('-windowed'),
			{ name: 'Skip the intro video', text: '-novid', about: 'Goes straight to the menu.' },
			developerConsole,
		],
	},
	source2: {
		name: 'Source 2',
		note: "Set borderless in the game's own video settings. Older options such as -novid and -high no longer help here.",
		choices: [
			{ name: 'Fullscreen', text: '-fullscreen', about: 'Starts in fullscreen.', group: 'window' },
			graphics('DirectX 11', '-dx11'),
			graphics('Vulkan', '-vulkan'),
			developerConsole,
		],
	},
	'': {
		name: '',
		note: "Toolkit doesn't recognise this game's engine. Many games support these, but this one may ignore them.",
		choices: [windowed('-windowed'), { name: 'Fullscreen', text: '-fullscreen', about: 'Starts in fullscreen.', group: 'window' }, developerConsole],
	},
};

// Other spellings of the same option.
const SAME: Record<string, string> = { '-window': '-windowed', '-sw': '-windowed', '-startwindowed': '-windowed', '-full': '-fullscreen', '-d3d11': '-dx11', '-d3d12': '-dx12' };
const TAKES_VALUE = new Set(['-screen-fullscreen', '-window-mode']);

interface Part {
	flag: string;
	value: string;
	start: number;
	end: number;
}

/** The options in a text, with their places. Anything up to %command% belongs to another program, so it is left out. */
function read(text: string): Part[] {
	const marker = text.toLowerCase().lastIndexOf('%command%');
	const from = marker < 0 ? 0 : marker + '%command%'.length;
	const parts: Part[] = [];
	for (const match of text.slice(from).matchAll(/(?:"[^"]*"|[^\s"])+/g)) {
		const start = from + match.index!;
		const last = parts[parts.length - 1];
		if (last && TAKES_VALUE.has(last.flag) && !last.value && !/^[-+]/.test(match[0])) {
			last.value = match[0].toLowerCase();
			last.end = start + match[0].length;
			continue;
		}
		const flag = match[0].toLowerCase();
		parts.push({ flag: SAME[flag] ?? flag, value: '', start, end: start + match[0].length });
	}
	return parts;
}

const matches = (text: string, choice: Choice) => {
	const parts = read(text);
	return read(choice.text).every((want) => parts.some((part) => part.flag === want.flag && part.value === want.value));
};

/** Whether a choice is on. Of a group, only the closest match is, since borderless contains windowed. */
export function isOn(text: string, choice: Choice, all: Choice[]): boolean {
	if (!matches(text, choice)) return false;
	return !all.some((other) => other !== choice && other.group && other.group === choice.group && read(other.text).length > read(choice.text).length && matches(text, other));
}

/** Turns a choice on or off and leaves everything else in the text as it was. */
export function toggle(text: string, choice: Choice, all: Choice[]): string {
	const on = !isOn(text, choice, all);
	const clear = on && choice.group ? all.filter((other) => other.group === choice.group) : [choice];
	const flags = new Set(clear.flatMap((one) => read(one.text).map((part) => part.flag)));
	let result = text;
	for (const part of read(text).reverse()) {
		if (flags.has(part.flag)) result = `${result.slice(0, part.start).trimEnd()} ${result.slice(part.end).trimStart()}`.trim();
	}
	return on ? `${result} ${choice.text}`.trim() : result;
}
