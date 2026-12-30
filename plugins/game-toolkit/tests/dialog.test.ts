import { expect, mock, test } from 'bun:test';
import { existsSync, readFileSync, readdirSync } from 'fs';

// Steam's own code that finds the dialog manager for a window, read from the installed client.
const dir = 'C:/Program Files (x86)/Steam/steamui/';
const file = existsSync(dir) ? readdirSync(dir).find((f) => f.endsWith('.js') && /GetModalManager\(\w\)\{let/.test(readFileSync(dir + f, 'utf8'))) : undefined;
const body = file ? readFileSync(dir + file, 'utf8').match(/(GetModalManager\(\w\)\{let.*?\)\),\w\})/)![1] : "";
const Lookup = new Function('managers', `const make = class {}; return { m_mapModalManager: managers, ${body.replace(/new \w+,/, 'new make,')} };`);

const managers = new WeakMap();
const mainManager = {};
const mainWindow = { document: { title: 'Steam' } };
managers.set(mainWindow, mainManager);
const steam = file ? Lookup(managers) : undefined;
let opened: any[] = [];
let messages: string[] = [];
mock.module('millennium', () => ({ showModal: (_: unknown, parent: any, props: any) => opened.push({ manager: steam.GetModalManager(parent), props }) }));
mock.module('../frontend/message', () => ({ notify: (_: string, body: string) => messages.push(body) }));
const { openDialog } = await import('../frontend/dialog');
const anchor = { ownerDocument: { defaultView: mainWindow } } as any;

test.skipIf(!file)('passing the clicked element is what made Steam throw', () => {
	expect(() => steam.GetModalManager(anchor)).toThrow(/title/);
});

test.skipIf(!file)("dialogs open in the main window's own manager", () => {
	openDialog('x', anchor, 'Launch profiles', 760, 520);
	expect(opened).toHaveLength(1);
	expect(opened[0].manager).toBe(mainManager);
	expect(opened[0].props).toMatchObject({ strTitle: 'Launch profiles', popupWidth: 760 });
	expect(messages).toEqual([]);
});

test.skipIf(!file)('a failure is shown instead of nothing happening', () => {
	openDialog('x', { ownerDocument: { defaultView: {} } } as any, 'Launch profiles', 760, 520);
	expect(messages).toEqual(["Steam couldn't open this window"]);
});
