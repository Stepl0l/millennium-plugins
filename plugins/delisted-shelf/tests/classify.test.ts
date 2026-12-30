import { expect, test } from 'bun:test';
import { classify, needsSecondLook, withOtherCountry, type Memory, type StoreItem } from '../frontend/classify';
import saved from './store_replies.json';

const items = new Map([...saved.US, ...saved.RU].map((item) => [item.id, item as StoreItem]));
const NOTHING: Memory = { reviewed: false, released: false };
const verdict = (id: number, memory = NOTHING) => classify(items.get(id)!, memory)!;
const changed = (id: number, change: Partial<StoreItem>) => classify({ ...items.get(id)!, ...change }, NOTHING)!;

const CASES: [string, number, string][] = [
	['Spec Ops: The Line', 50300, 'removed'],
	['The Crew', 241560, 'removed'],
	['Forza Horizon 4', 1293830, 'removed'],
	['Concord', 2443720, 'removed'],
	['Battleborn', 394230, 'removed'],
	['Dark Souls: Prepare To Die', 211420, 'removed'],
	['Robocraft', 301520, 'removed'],
	['Battlefield: Bad Company 2', 24960, 'removed'],
	['Prey (2006)', 3970, 'cannot-buy'],
	['Sleeping Dogs, original', 202170, 'cannot-buy'],
	['GTA V Legacy', 271590, 'cannot-buy'],
	['Terraria', 105600, 'sold'],
	['Portal 2', 620, 'sold'],
	['Skyrim 2011, hidden but sold', 72850, 'sold'],
	['Dragon Age: Origins, hidden but sold', 17450, 'sold'],
	['Borderlands GOTY, hidden but sold', 8980, 'sold'],
	['HL2: Episode One, only in a pack', 380, 'sold'],
	['Team Fortress 2, free', 440, 'sold'],
	['Dota 2, free', 570, 'sold'],
	['Artifact, free', 583950, 'sold'],
	['Unreleased game', 5630490, 'excluded'],
	['Phantom Liberty, DLC', 2138330, 'excluded'],
	['Euro Truck Simulator 2 Demo', 231120, 'excluded'],
	['MW2 multiplayer, part of a game', 10190, 'excluded'],
	['Metro Exodus Enhanced, never sold alone', 1449560, 'excluded'],
	['Deadpool, nothing remembered', 224060, 'unsure'],
	['Spacewar, never sold', 480, 'unsure'],
	['Wolfenstein II asked from Russia', 612880, 'region'],
];
test.each(CASES)('%s', (_name, id, expected) => expect(verdict(id).status as string).toBe(expected));

test('a missing page is only called removed when Steam remembers reviews', () => {
	expect(verdict(224060, { reviewed: true, released: true }).status).toBe('removed');
	expect(verdict(224060, { reviewed: false, released: true })).toEqual({ status: 'cannot-buy', reason: 'gone-date' });
});
test('free but hidden', () => expect(changed(570, { unlisted: true }).status).toBe('free-hidden'));
test('an answer that is neither found nor missing is not a verdict', () => expect(classify({ id: 1, success: 2 }, NOTHING)).toBeUndefined());
test('quotes the publisher only when it explains something', () => {
	expect(verdict(241560).note).toStartWith('All editions and additional content for The Crew are no longer available');
	expect(verdict(2443720).note).toBeUndefined();
});
test('a second country can only soften the answer', () => {
	const gone = verdict(50300);
	expect(needsSecondLook(gone)).toBe(true);
	expect(needsSecondLook(verdict(620))).toBe(false);
	expect(withOtherCountry(gone, verdict(620)).status).toBe('region');
	expect(withOtherCountry(gone, gone)).toBe(gone);
});
