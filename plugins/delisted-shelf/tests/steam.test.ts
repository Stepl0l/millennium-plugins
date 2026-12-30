import { expect, test } from 'bun:test';

const app = (appid: number, more = {}) => ({ appid, app_type: 1, display_name: `Game ${appid}`, BIsOwned: () => true, BIsModOrShortcut: () => false, ...more });
(globalThis as any).window = globalThis;
(globalThis as any).appStore = {
	allApps: [app(1), app(2, { owner_account_id: 77 }), app(3, { BIsOwned: () => false }), app(4, { app_type: 4 }), app(5, { BIsModOrShortcut: () => true }), app(6, { owner_account_id: 0 })],
};
const { libraryGames } = await import('../frontend/steam');

test('family shared games are kept and marked; other entries are left out', () => {
	expect(libraryGames().map((game) => [game.id, game.shared])).toEqual([[1, false], [2, true], [6, false]]);
});
