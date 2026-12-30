import { DialogButton, TextField } from 'millennium';
import { useEffect, useState, type CSSProperties } from 'react';
import { matches, maxLevel, view, type CardSet, type Sort, type Surplus, type TypeFilter } from './inventory';
import { cancel, check, getState, load, subscribe, wantSell, wantSpares, type Result } from './scan';
import { imageUrl, openBadge, openInventory } from './steam';

const AT_ONCE = 50;
const FILTERS: [TypeFilter, string][] = [
	['all', 'All'],
	['card', 'Cards'],
	['foil', 'Foil cards'],
	['background', 'Backgrounds'],
	['emoticon', 'Emoticons'],
];
const SORTS: [Sort, string][] = [
	['spare', 'Most spares'],
	['game', 'Game'],
];

const accent = 'var(--gd-accent, var(--gr-accent-text, #66c0f4))';
const muted: CSSProperties = { color: '#8f98a0', fontSize: '12px', lineHeight: '17px' };
const button: CSSProperties = { width: 'auto', minWidth: 0, flex: 'none', padding: '0 16px' };
const row: CSSProperties = { display: 'flex', alignItems: 'center', gap: '12px' };

const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString()} ${count === 1 ? one : many}`;

function summary({ items, read }: Result): string {
	if (!read) return 'Your inventory has no Steam community items.';
	if (!items.length) return `No spares among your ${plural(read, 'item')}.`;
	const spares = items.reduce((sum, item) => sum + item.spare, 0);
	return `${plural(spares, 'spare item')} of ${plural(items.length, 'kind')}, from ${plural(read, 'item')} in your inventory`;
}

function badgeNote({ games, unreadGames }: Result): string | undefined {
	if (!unreadGames) return undefined;
	if (unreadGames === games) return 'Badge levels could not be read, so only duplicates are listed. Cards for finished badges are not marked.';
	return `Badge levels could not be read for ${unreadGames} of ${plural(games, 'game')}. For those, only duplicates are listed.`;
}

function setNote({ sets, unreadSets }: Result): string | undefined {
	if (!sets) return 'Check again to find card sets you can turn into badges, and to get Sell buttons.';
	if (unreadSets) return `The card list could not be read for ${plural(unreadSets, 'game')}, so sets for those may be missing here.`;
	return undefined;
}

function SetRow({ set }: { set: CardSet }) {
	return (
		<div data-set="" style={{ ...row, flexWrap: 'wrap', padding: '10px 0', borderTop: '1px solid #ffffff14' }}>
			<div style={{ flex: '1 1 160px', minWidth: 0, overflowWrap: 'anywhere' }}>
				<div style={{ color: '#fff', fontSize: '14px' }}>
					{set.game}
					{set.foil && ' (foil)'}
				</div>
				<div style={{ ...muted, ...(set.ready ? { color: '#a3cf06' } : {}) }}>
					{set.ready ? `${plural(set.ready, 'full set')} ready to craft` : `${set.have} of ${set.size} cards. Missing ${set.missing ?? 'one card'}`}
				</div>
			</div>
			<DialogButton style={button} onClick={(event) => openBadge(event.currentTarget.ownerDocument, set.appid, set.foil)}>
				{set.ready ? 'Craft badge' : 'View badge'}
			</DialogButton>
		</div>
	);
}

function kind(item: Surplus): string {
	if (item.type === 'background') return 'Background';
	if (item.type === 'emoticon') return 'Emoticon';
	const card = item.foil ? 'Foil card' : 'Card';
	if (item.level === undefined) return `${card}, badge level unknown`;
	const max = maxLevel(item);
	return item.level >= max ? `${card}, badge finished (level ${max})` : `${card}, badge level ${item.level} of ${max}`;
}

function limits(item: Surplus): string[] {
	const say = (allowed: number, what: string) => {
		if (allowed >= item.count) return [];
		return [allowed ? `${item.count - allowed} of ${item.count} can't be ${what}` : `Can't be ${what}`];
	};
	return [...say(item.tradable, 'traded'), ...say(item.marketable, 'sold on the Market')];
}

function Choices<T extends string>(props: { options: [T, string][]; value: T; onPick: (value: T) => void }) {
	return (
		<div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
			{props.options.map(([value, label]) => (
				<DialogButton
					key={value}
					aria-pressed={value === props.value}
					style={{ ...button, padding: '0 12px', boxShadow: value === props.value ? `inset 0 -2px 0 ${accent}` : 'none' }}
					onClick={() => props.onPick(value)}
				>
					{label}
				</DialogButton>
			))}
		</div>
	);
}

function Row({ item }: { item: Surplus }) {
	const marks = limits(item);
	return (
		<div data-row="" style={{ ...row, flexWrap: 'wrap', padding: '10px 0', borderTop: '1px solid #ffffff14' }}>
			<div style={{ width: '48px', height: '48px', flex: 'none' }}>
				{item.icon && (
					<img
						src={imageUrl(item.icon)}
						alt=""
						loading="lazy"
						style={{ width: '100%', height: '100%', objectFit: 'contain' }}
						onError={(event) => (event.currentTarget.style.visibility = 'hidden')}
					/>
				)}
			</div>
			<div style={{ flex: '1 1 120px', minWidth: 0, overflowWrap: 'anywhere' }}>
				<div style={{ color: '#fff', fontSize: '14px' }}>{item.name}</div>
				<div style={muted}>
					{item.game} · {kind(item)}
				</div>
				{marks.length > 0 && <div style={{ ...muted, color: '#e5b143' }}>{marks.join(' · ')}</div>}
			</div>
			<div style={{ flex: '1 0 70px', maxWidth: '110px', whiteSpace: 'nowrap' }}>
				<div style={{ color: '#fff', fontSize: '14px' }}>{item.spare.toLocaleString()} spare</div>
				<div style={muted}>you have {item.count.toLocaleString()}</div>
			</div>
			{!!item.sellable?.length && (
				<DialogButton
					style={button}
					onClick={(event) => {
						wantSell(item.classid);
						openInventory(event.currentTarget.ownerDocument);
					}}
				>
					Sell
				</DialogButton>
			)}
			<DialogButton style={button} onClick={(event) => openInventory(event.currentTarget.ownerDocument, item.assetid)}>
				Show in inventory
			</DialogButton>
		</div>
	);
}

export function Settings() {
	const [state, setState] = useState(getState());
	const [filter, setFilter] = useState<TypeFilter>('all');
	const [sort, setSort] = useState<Sort>('spare');
	const [search, setSearch] = useState('');
	const [shown, setShown] = useState(AT_ONCE);

	useEffect(() => {
		const stop = subscribe(() => setState(getState()));
		load();
		return stop;
	}, []);

	const { result, progress, problem, note } = state;
	const items = result?.items ?? [];
	const sets = result?.sets ?? [];
	const found = view(items, filter, sort, search);
	const present = FILTERS.filter(([value]) => value === filter || items.some((item) => matches(item, value)));
	const pick = <T,>(set: (value: T) => void) => (value: T) => {
		set(value);
		setShown(AT_ONCE);
	};

	return (
		<div style={{ padding: '4px 0 24px' }}>
			<div style={{ ...row, flexWrap: 'wrap' }}>
				<div style={{ flex: '1 1 200px', minWidth: 0 }}>
					<div style={{ color: '#fff', fontSize: '15px' }}>{result ? summary(result) : 'Find duplicate cards, backgrounds and emoticons'}</div>
					<div style={muted} role="status">
						{progress ?? (result ? `Checked ${new Date(result.date).toLocaleString()}` : 'Nothing is read until you press the button.')}
					</div>
				</div>
				{progress ? (
					<DialogButton style={button} onClick={cancel}>
						Cancel
					</DialogButton>
				) : (
					<DialogButton style={button} onClick={() => void check()}>
						Check my inventory
					</DialogButton>
				)}
				{items.length > 0 && (
					<DialogButton
						style={button}
						onClick={(event) => {
							wantSpares();
							openInventory(event.currentTarget.ownerDocument);
						}}
					>
						Show spares in my inventory
					</DialogButton>
				)}
			</div>
			{problem && <div style={{ ...muted, color: '#e5b143', marginTop: '8px' }}>{problem}</div>}
			{problem && result && <div style={muted}>The list below is from your last check.</div>}
			{note && <div style={{ ...muted, marginTop: '8px' }}>{note}</div>}
			{result && badgeNote(result) && <div style={{ ...muted, color: '#e5b143', marginTop: '8px' }}>{badgeNote(result)}</div>}
			{result && result.unknown > 0 && (
				<div style={{ ...muted, marginTop: '8px' }}>Steam sent no details for {plural(result.unknown, 'item')}, so they are left out.</div>
			)}
			<div style={{ ...muted, marginTop: '8px' }}>
				Sell opens Steam's own sell window and Craft badge opens Steam's badge page. You set the price and confirm there; this plugin never
				does it for you. One of each item is kept, plus any cards needed for sets you can craft now. The rest count as spare.
			</div>
			{result && setNote(result) && <div style={{ ...muted, color: '#e5b143', marginTop: '8px' }}>{setNote(result)}</div>}
			{sets.length > 0 && (
				<div style={{ margin: '16px 0 8px' }}>
					<div style={{ color: '#fff', fontSize: '15px', marginBottom: '8px' }}>Card sets</div>
					{sets.map((set) => (
						<SetRow key={`${set.appid}_${set.foil}`} set={set} />
					))}
				</div>
			)}
			{items.length > 0 && (
				<>
					<div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '12px', margin: '16px 0 8px' }}>
						<Choices options={present} value={filter} onPick={pick(setFilter)} />
						<div style={{ ...row, gap: '8px' }}>
							<span style={muted}>Sort by</span>
							<Choices options={SORTS} value={sort} onPick={pick(setSort)} />
						</div>
					</div>
					<TextField label="Search by item or game" value={search} onChange={(event) => pick(setSearch)(event.currentTarget.value)} />
					<div style={{ ...muted, margin: '8px 0' }}>
						{found.length ? `Showing ${Math.min(shown, found.length).toLocaleString()} of ${found.length.toLocaleString()}` : 'Nothing matches.'}
					</div>
					{found.slice(0, shown).map((item) => (
						<Row key={item.classid} item={item} />
					))}
					{found.length > shown && (
						<DialogButton style={{ ...button, marginTop: '12px' }} onClick={() => setShown(shown + AT_ONCE)}>
							Show more
						</DialogButton>
					)}
				</>
			)}
		</div>
	);
}
