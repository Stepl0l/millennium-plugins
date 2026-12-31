// Runs this plugin's messages through the message code of the Steam client installed on this PC (read only; nothing
// is sent). Skipped if Steam is not there.
import { expect, mock, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'fs';
import { description } from './made_up';

const UI = 'C:/Program Files (x86)/Steam/steamui';
const g = globalThis as any;
g.window ??= g;
const chunks = existsSync(UI) ? readdirSync(UI).filter((name) => name.endsWith('.js')) : [];
const withText = (text: string) => chunks.filter((name) => readFileSync(`${UI}/${name}`, 'utf8').includes(text));
// Old builds leave files behind, so follow the page Steam really loads.
const current = (names: string[]) => names.filter((name) => /from"\.\/chunk~/.test(readFileSync(`${UI}/${name}`, 'utf8')));
const playerFile = current(withText('`Player.GetGameBadgeLevels#1`'))[0];
const econFile = current(withText('`Econ.GetInventoryItemsWithDescriptions#1`'))[0];

(playerFile && econFile ? test : test.skip)('requests and replies agree with the installed client', async () => {
	const service: any = Object.values(await import(`${UI}/${playerFile}`)).find((one: any) => typeof one?.GetGameBadgeLevels === 'function');
	expect(service).toBeDefined();
	mock.module('millennium', () => ({ findModuleExport: () => service }));

	// Take the client's own inventory classes out of its code, wired to the client's own protobuf library.
	const code = readFileSync(`${UI}/${econFile}`, 'utf8');
	const end = code.indexOf('CEcon_GetInventoryItemsWithDescriptions_Response`');
	const source = code.slice(code.lastIndexOf('=class', code.indexOf('`CEconItem_DescriptionLine`')) - 12, code.indexOf('}}', end) + 2);
	let captured: any;
	service.GetGameBadgeLevels({ SendMsg: (_: string, message: any, type: any) => ((captured = { message, type }), 0) }, { appid: 1 });
	const envelope = captured.message.constructor;
	expect(typeof envelope.InitFromObject).toBe('function');

	const start = source.search(/[\w$]+=class/);
	const classes = source.slice(start);
	const names = [...classes.matchAll(/(?:^|,)([\w$]+)=class /g)].map((match) => match[1]);
	const last = (kind: string) => {
		const at = classes.indexOf(`\`${kind}\``);
		return names.filter((name) => classes.indexOf(`${name}=class `) < at).at(-1)!;
	};
	const imported = code.match(/import\{([^}]*)\}from"\.\/chunk~3126832f23/)?.[1] ?? '';
	const shared: any = await import(`${UI}/chunk~3126832f23.js`);
	const scope: Record<string, any> = {};
	for (const pair of imported.split(',')) {
		const [from, to] = pair.split(' as ');
		scope[to ?? from] = shared[from];
	}
	const library = classes.match(/extends ([\w$]+)\.Message/)![1];
	const pb = Object.values(shared).map((one: any) => { try { return typeof one === 'function' && one.length === 0 && !/^class/.test(String(one)) ? one() : undefined; } catch { return undefined; } })
		.find((one: any) => one?.BinaryReader && one?.Message);
	scope[library] = pb;
	const wanted = { request: last('CEcon_GetInventoryItemsWithDescriptions_Request'), response: last('CEcon_GetInventoryItemsWithDescriptions_Response') };
	const theirs = new Function(...Object.keys(scope), `var ${classes};return{request:${wanted.request},response:${wanted.response}}`)(...Object.values(scope));

	// Our request, read by Steam's class.
	const fields = { steamid: '76561190000000001', appid: 753, contextid: 6, get_descriptions: true, language: 'english', start_assetid: '12345678901234567', count: 1000 };
	const { RequestMessage } = await import('../frontend/wire');
	expect(theirs.request.deserializeBinary(new RequestMessage(fields).serializeBinary()).toObject()).toMatchObject({ ...fields, contextid: '6' });

	// A made-up reply, written by Steam's class and carried through the whole plugin path.
	const tradable = { ...description({ classid: '18446744073709551615', copies: 1, name: 'Kärtchen 猫', foil: true }), tradable: true, marketable: false };
	const answer = theirs.response.fromObject({
		assets: [{ appid: 753, contextid: '6', assetid: '31234567890', classid: '18446744073709551615', instanceid: '0', amount: '2' }],
		descriptions: [{ ...tradable, descriptions: [{ value: 'skipped' }] }],
		more_items: true, last_assetid: '31234567890', total_inventory_count: 5,
	}).serializeBinary();
	const asked: any[] = [];
	const transport = {
		SendMsg: async (name: string, message: any, type: any) => {
			asked.push([name, message.Body().serializeBinary()]);
			const response = envelope.Init(type);
			type.deserializeBinaryFromReader(response.Body(), new pb.BinaryReader(name.startsWith('Econ') ? answer : badge));
			response.Hdr().set_eresult(1);
			return response;
		},
	};
	const badge = captured.type.fromObject({ badges: [{ level: 5, series: 1, border_color: 0 }, { level: 1, series: 1, border_color: 1 }] }).serializeBinary();
	g.App = { m_cm: { logged_on: true, GetServiceTransport: () => transport } };
	const { clientPage, badgeLevels } = await import('../frontend/steam');
	const page = await clientPage(fields.steamid, 'english', '');
	expect(page.assets).toEqual([{ assetid: '31234567890', classid: '18446744073709551615', instanceid: '0', amount: 2 }]);
	expect(page.descriptions[0]).toMatchObject({ name: 'Kärtchen 猫', hash: '10-Kärtchen 猫', tradable: true, marketable: false, appid: 10 });
	expect(page.descriptions[0].tags.map((tag) => tag.internal)).toEqual(['app_10', 'cardborder_1', 'item_class_2']);
	expect([page.more, page.last, page.total]).toEqual([true, '31234567890', 5]);
	expect(asked[0][0]).toBe('Econ.GetInventoryItemsWithDescriptions#1');
	expect(theirs.request.deserializeBinary(asked[0][1]).toObject().start_assetid ?? null).toBeNull();
	expect(await badgeLevels(10)).toEqual({ normal: 5, foil: 1 });
	// The full message, as it would go out.
	expect(envelope.InitFromObject(RequestMessage, fields).Serialize().length).toBeGreaterThan(40);
});
