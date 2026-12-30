import { afterEach, expect, mock, spyOn, test } from 'bun:test';

const g = globalThis as any;
g.window ??= g;
mock.module('react', () => ({ useEffect: () => {}, useState: () => [] }));
const { describeClear } = await import('../frontend/shaders');
const { needsRestart, VERSION } = await import('../frontend/version');

const GB = 1024 ** 3;
const quiet = spyOn(console, 'error').mockImplementation(() => {});
afterEach(() => quiet.mockClear());

test('says how much was moved and what was left', () => {
	expect(describeClear({ code: 'ok', files: 3, bytes: 2 * GB, busy_files: 0, busy_bytes: 0 })).toBe('Moved 2.0 GB to the Recycle Bin.');
	expect(describeClear({ code: 'ok', files: 3, bytes: 2 * GB, busy_files: 1, busy_bytes: GB })).toBe(
		'Moved 2.0 GB to the Recycle Bin. Left 1 file (1.0 GB) that other programs are using.',
	);
});

test('never claims success for anything else', () => {
	for (const code of ['changed', 'missing', 'game-running', 'game-updating', 'any-running', 'steam-unknown', 'busy', 'links', 'too-big', 'bin-full', 'bin-off', 'bin-unknown', 'unsupported'])
		expect(describeClear({ code })).toStartWith('Nothing was');
	expect(describeClear({ code: 'no such code' })).toStartWith('Something went wrong');
	expect(describeClear({ code: 'not-confirmed', files: 2, bytes: GB })).toContain('Please check there');
	expect(describeClear({ code: 'stopped', files: 2, bytes: GB })).toContain('had to stop');
});

test('an old or silent backend asks for a restart', async () => {
	g.backend = { get_version: async () => VERSION };
	expect(await needsRestart()).toBe(false);
	g.backend = { get_version: async () => '0.2.0' };
	expect(await needsRestart()).toBe(true);
	g.backend = {};
	expect(await needsRestart()).toBe(true);
});
