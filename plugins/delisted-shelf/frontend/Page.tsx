import { DialogButton } from 'millennium';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { cancel, check, getState, isStale, load, setCountry, subscribe, type Entry } from './checker';
import { LABELS, REASONS, type Status } from './classify';
import { coverUrls, libraryGames, openGamePage, type Game } from './steam';
import { needsRestart } from './version';

const SHARED_KEY = 'delisted-shelf-shared';
const PAGE_SIZE = 60;
const ACCENT = 'var(--gd-accent, var(--gr-accent-text, #66c0f4))';
const muted = { color: '#8f98a0', fontSize: '12px', lineHeight: '17px' };
const button = { width: 'auto', minWidth: 0, flex: 'none', padding: '0 16px' };
const field = {
	background: '#00000040',
	border: '1px solid #ffffff26',
	borderRadius: '3px',
	color: '#dcdedf',
	font: 'inherit',
	fontSize: '13px',
	padding: '7px 10px',
};

const SHELF: Status[] = ['removed', 'cannot-buy', 'free-hidden'];
const FILTERS: { name: string; statuses: Status[] }[] = [
	{ name: 'On the shelf', statuses: SHELF },
	{ name: 'Removed', statuses: ['removed'] },
	{ name: "Can't be bought", statuses: ['cannot-buy'] },
	{ name: 'Free, not listed', statuses: ['free-hidden'] },
	{ name: 'Not in your country', statuses: ['region'] },
	{ name: 'Not sure', statuses: ['unsure'] },
];
const COLORS: Partial<Record<Status, string>> = { removed: '#e5745b', 'cannot-buy': '#e5b143', 'free-hidden': '#a3cf06' };

function hours(minutes: number): string {
	if (!minutes) return 'Never played';
	return minutes < 60 ? `${minutes} min` : `${(minutes / 60).toFixed(minutes < 600 ? 1 : 0)} h`;
}

function Cover({ game }: { game: Game }) {
	const urls = useMemo(() => coverUrls(game.app), [game.app]);
	const [index, setIndex] = useState(0);
	const box = { width: '100%', aspectRatio: '2 / 3', borderRadius: '4px', background: '#23262e' };
	if (index < urls.length) {
		return <img src={urls[index]} alt="" loading="lazy" onError={() => setIndex(index + 1)} style={{ ...box, display: 'block', objectFit: 'cover' }} />;
	}
	return (
		<div style={{ ...box, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '8px', boxSizing: 'border-box', textAlign: 'center' }}>
			{game.name}
		</div>
	);
}

function Card({ game, entry }: { game: Game; entry: Entry }) {
	const checked = new Date(entry.at * 1000).toLocaleDateString();
	const details = [REASONS[entry.reason], entry.note && `Store page says: "${entry.note}"`, `Checked ${checked}.`].filter(Boolean).join('\n\n');
	return (
		<button
			type="button"
			title={details}
			onClick={() => openGamePage(game.id)}
			style={{ all: 'unset', boxSizing: 'border-box', cursor: 'pointer', minWidth: 0, color: '#dcdedf', fontSize: '13px', lineHeight: '17px' }}
		>
			<div style={{ position: 'relative' }}>
				<Cover game={game} />
				{game.shared && (
					<div style={{ position: 'absolute', top: '6px', left: '6px', padding: '1px 6px', borderRadius: '3px', background: '#000000cc', color: '#fff', fontSize: '11px' }}>
						Shared
					</div>
				)}
			</div>
			<div style={{ color: '#fff', marginTop: '7px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{game.name}</div>
			<div style={{ color: COLORS[entry.status] ?? '#8f98a0', fontSize: '12px' }}>{LABELS[entry.status]}</div>
			<div style={muted}>
				{game.installed ? 'Installed' : 'Not installed'} · {hours(game.minutes)}
			</div>
		</button>
	);
}

function Switch({ label, on, disabled, onChange }: { label: string; on: boolean; disabled: boolean; onChange: (on: boolean) => void }) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={on}
			disabled={disabled}
			onClick={() => onChange(!on)}
			style={{ ...field, display: 'inline-flex', alignItems: 'center', gap: '9px', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.5 : 1 }}
		>
			<span style={{ position: 'relative', width: '30px', height: '16px', borderRadius: '8px', background: on ? ACCENT : '#ffffff33', transition: 'background .15s' }}>
				<span style={{ position: 'absolute', top: '2px', left: on ? '16px' : '2px', width: '12px', height: '12px', borderRadius: '50%', background: '#fff', transition: 'left .15s' }} />
			</span>
			{label}
		</button>
	);
}

export function Page() {
	const state = useSyncExternalStore(subscribe, getState);
	const [library, setLibrary] = useState<Game[]>([]);
	const [shared, setShared] = useState(() => localStorage.getItem(SHARED_KEY) === '1');
	const [filter, setFilter] = useState(FILTERS[0]);
	const [search, setSearch] = useState('');
	const [shown, setShown] = useState(PAGE_SIZE);
	const [country, setCountryText] = useState('');
	const [restart, setRestart] = useState(false);

	useEffect(() => {
		let open = true;
		load();
		setLibrary(libraryGames());
		needsRestart().then((needed) => open && setRestart(needed));
		return () => {
			open = false;
		};
	}, []);
	useEffect(() => setCountryText(state.country), [state.country]);
	useEffect(() => setShown(PAGE_SIZE), [filter, search, shared]);

	const { results, running } = state;
	const games = library.filter((game) => shared || !game.shared);
	const sharedCount = library.filter((game) => game.shared).length;
	const count = (statuses: Status[]) => games.filter((game) => results[game.id] && statuses.includes(results[game.id].status)).length;
	const unchecked = games.filter((game) => !results[game.id]).length;
	const due = games.filter((game) => isStale(results[game.id])).length;
	const words = search.trim().toLowerCase();
	const matches = games.filter((game) => {
		const entry = results[game.id];
		return entry && filter.statuses.includes(entry.status) && game.name.toLowerCase().includes(words);
	});

	const summary = running
		? `Checked ${state.done} of ${state.total}…`
		: !library.length
			? "Steam hasn't loaded your games yet. Close this page and open it again."
			: `${games.length} games, ${unchecked} not checked yet${due > unchecked ? `, ${due - unchecked} due for another check` : ''}`;

	return (
		<div style={{ padding: '4px 0 24px' }}>
			<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px' }}>
				<div style={{ flex: '1 1 150px', minWidth: 0 }}>
					<div style={{ color: '#fff', fontSize: '15px' }}>{shared ? 'Games you own or borrow that left the store' : 'Games you own that left the store'}</div>
					<div role="status" style={muted}>
						{summary}
						{!running && state.message && ` · ${state.message}`}
					</div>
				</div>
				{running ? (
					<DialogButton style={button} onClick={cancel}>
						Cancel
					</DialogButton>
				) : (
					<DialogButton style={button} disabled={restart || !games.length} onClick={() => check(games)}>
						Check my library
					</DialogButton>
				)}
			</div>
			{running && (
				<div style={{ height: '4px', marginTop: '10px', borderRadius: '2px', background: '#ffffff1f' }}>
					<div style={{ height: '100%', width: `${(100 * state.done) / state.total}%`, borderRadius: '2px', background: ACCENT, transition: 'width .3s' }} />
				</div>
			)}
			{restart && (
				<div style={{ color: '#e5b143', fontSize: '13px', marginTop: '10px' }}>
					Delisted Shelf needs a full restart: choose Steam &gt; Exit, then open Steam again.
				</div>
			)}
			<div style={{ ...muted, marginTop: '10px' }}>
				Asks Steam's own store about your games, 100 at a time. It sends game numbers and a country, never your name or account. Results are kept for 30
				days.
				<label style={{ marginLeft: '6px' }}>
					Store country:{' '}
					<input
						value={country}
						maxLength={2}
						disabled={running}
						onChange={(event) => {
							const text = event.target.value.toUpperCase();
							setCountryText(text);
							setCountry(text);
						}}
						style={{ ...field, width: '26px', padding: '2px 6px', textAlign: 'center' }}
					/>
				</label>
			</div>
			<div style={{ marginTop: '12px' }}>
				<Switch
					label={`Family shared (${sharedCount})`}
					on={shared}
					disabled={running}
					onChange={(on) => {
						localStorage.setItem(SHARED_KEY, on ? '1' : '0');
						setShared(on);
					}}
				/>
			</div>

			<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', margin: '18px 0 14px' }}>
				{FILTERS.map((item) => (
					<button
						key={item.name}
						type="button"
						aria-pressed={item === filter}
						onClick={() => setFilter(item)}
						style={{
							...field,
							cursor: 'pointer',
							color: item === filter ? '#fff' : '#b8bcbf',
							borderColor: item === filter ? ACCENT : '#ffffff26',
						}}
					>
						{item.name} ({count(item.statuses)})
					</button>
				))}
				<input
					type="search"
					placeholder="Search"
					aria-label="Search these games"
					value={search}
					onChange={(event) => setSearch(event.target.value)}
					style={{ ...field, flex: '1 1 140px', minWidth: 0 }}
				/>
			</div>

			{matches.length ? (
				<div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(130px, 45%), 1fr))', gap: '18px 14px', alignItems: 'start' }}>
					{matches.slice(0, shown).map((game) => (
						<Card key={game.id} game={game} entry={results[game.id]} />
					))}
				</div>
			) : (
				<div style={{ ...muted, padding: '24px 0', textAlign: 'center' }}>
					{unchecked === games.length ? 'Press Check my library to fill the shelf.' : 'Nothing here.'}
				</div>
			)}
			{matches.length > shown && (
				<DialogButton style={{ ...button, margin: '18px auto 0', display: 'block' }} onClick={() => setShown(shown + PAGE_SIZE)}>
					Show more ({matches.length - shown})
				</DialogButton>
			)}
		</div>
	);
}
