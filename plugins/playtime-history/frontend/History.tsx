import { ConfirmModal, DialogButton } from 'millennium';
import { useEffect, useMemo, useReducer, useState } from 'react';
import { Chart, periodName, Series } from './Chart';
import { openDialog } from './dialog';
import { notify } from './message';
import { buckets, duration, gameTotals, nextUnit, recordedDays, Slots, toCsv, Unit, unitStart } from './stats';
import { openFolder, steamTotals } from './steam';
import { addDays, dayStart, DAY_MS } from './time';
import type { Watcher } from './watch';

type RangeKey = '7' | '30' | '90' | 'year' | 'all';

// Checked with the dataviz palette validator for colour blindness and contrast on this surface.
const COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b'];
const OTHER = '#7d8794';
const RANGES: [RangeKey, string][] = [
	['7', '7 days'],
	['30', '30 days'],
	['90', '90 days'],
	['year', '12 months'],
	['all', 'All time'],
];
const UNITS: [Unit, string][] = [
	['day', 'Day'],
	['week', 'Week'],
	['month', 'Month'],
];
const MOST_BARS = 110;
const LISTED = 10;

const STYLE = `
.pth { color: #dcdedf; font-size: 13px; line-height: 18px; padding: 4px 0 24px; }
.pth button.pth-pick { font: inherit; color: #b8bfc7; background: transparent; border: 0; border-radius: 3px; padding: 5px 11px; cursor: pointer; }
.pth button.pth-pick:hover { color: #fff; background: #ffffff14; }
.pth button.pth-pick[aria-pressed="true"] { color: #fff; background: #ffffff26; font-weight: 600; }
.pth button.pth-pick:disabled { opacity: .35; cursor: default; background: transparent; }
.pth button.pth-pick:focus-visible, .pth .pth-bar:focus-visible, .pth .pth-scroll:focus-visible { outline: 2px solid var(--gd-accent, var(--gr-accent-text, #66c0f4)); outline-offset: -1px; }
.pth .pth-bar { outline: none; }
.pth .pth-group { display: flex; flex-wrap: wrap; background: #1b2028; border-radius: 4px; padding: 2px; }
.pth .pth-card { background: #1b2028; border-radius: 6px; padding: 14px 16px; margin-top: 12px; }
.pth .pth-muted { color: #9aa3ad; font-size: 12px; line-height: 17px; }
.pth .pth-cut { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.pth .pth-tip { position: absolute; top: 6px; z-index: 5; box-sizing: border-box; pointer-events: none; padding: 9px 12px; border-radius: 5px; background: #0f131a; box-shadow: 0 4px 18px #000a; font-size: 12px; }
.pth .pth-scroll { overflow: auto; max-height: 320px; color-scheme: dark; }
.pth table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
.pth th, .pth td { text-align: right; padding: 6px 10px; border-bottom: 1px solid #ffffff14; white-space: nowrap; font-weight: 400; }
.pth thead th { color: #9aa3ad; font-size: 12px; position: sticky; top: 0; background: #1b2028; max-width: 130px; overflow: hidden; text-overflow: ellipsis; }
.pth th:first-child { text-align: left; }
.pth .pth-scroll th:first-child { position: sticky; left: 0; z-index: 1; background: #1b2028; }
.pth .pth-scroll thead th:first-child { z-index: 2; }
`;

const DELETE_TEXT: Record<string, string> = {
	'bin-off': 'Not deleted: the Recycle Bin is turned off for this drive',
	'bin-unknown': "Not deleted: the Recycle Bin couldn't be checked",
	'bin-full': 'Not deleted: the Recycle Bin is too full. Empty it and try again',
	'too-big': 'Not deleted: the history is too large for the Recycle Bin',
	unsupported: "Not deleted: the Recycle Bin can't be used here",
	'in-use': 'Some files are open in another program. Close it and try again',
	'not-confirmed': "Windows didn't confirm the files are in the Recycle Bin. Check there",
};

const fullDate = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

function firstWeekday(): number {
	try {
		const locale = new Intl.Locale(navigator.language) as any;
		return ((locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1) % 7;
	} catch {
		return 1;
	}
}

/** The range's first moment and the moment after its last. `back` counts whole ranges into the past. */
function rangeOf(key: RangeKey, back: number, first: number, now: number): [number, number] {
	const tomorrow = addDays(now, 1);
	if (key === 'all') return [dayStart(first), tomorrow];
	if (key === 'year') {
		const d = new Date(now);
		const month = (shift: number) => new Date(d.getFullYear(), d.getMonth() + shift, 1).getTime();
		return [month(-11 - 12 * back), back ? month(1 - 12 * back) : tomorrow];
	}
	const days = Number(key);
	return [addDays(tomorrow, -days * (back + 1)), addDays(tomorrow, -days * back)];
}

function usualUnit(key: RangeKey, from: number, to: number): Unit {
	if (key === 'year') return 'month';
	const days = (to - from) / DAY_MS;
	return days <= 45 ? 'day' : days <= 200 ? 'week' : 'month';
}

function countBars(from: number, to: number, unit: Unit, firstDay: number): number {
	let count = 0;
	for (let at = unitStart(from, unit, firstDay); at < to && count <= MOST_BARS; at = nextUnit(at, unit)) count++;
	return count;
}

function Pick<T extends string>({ label, options, value, onPick }: { label: string; options: [T, string, boolean?][]; value: T; onPick(value: T): void }) {
	return (
		<div className="pth-group" role="group" aria-label={label}>
			{options.map(([key, name, off]) => (
				<button key={key} type="button" className="pth-pick" aria-pressed={key === value ? 'true' : 'false'} disabled={!!off} onClick={() => onPick(key)}>
					{name}
				</button>
			))}
		</div>
	);
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
	return (
		<div className="pth-card" style={{ flex: '1 1 150px', minWidth: 0, marginTop: 0 }}>
			<div className="pth-muted">{label}</div>
			<div className="pth-cut" title={value} style={{ color: '#fff', fontSize: '20px', lineHeight: '28px', fontWeight: 600 }}>
				{value}
			</div>
			{note && <div className="pth-muted">{note}</div>}
		</div>
	);
}

function GameRows({ rows, total }: { rows: { key: number; name: string; seconds: number }[]; total: number }) {
	return (
		<table>
			<tbody>
				{rows.map((row) => (
					<tr key={row.key}>
						<th scope="row" style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', paddingLeft: 0 }}>
							{row.name}
						</th>
						<td>{duration(row.seconds)}</td>
						<td style={{ color: '#9aa3ad', width: '36px', paddingRight: 0 }}>{total ? `${Math.round((row.seconds / total) * 100)}%` : ''}</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

/** What Steam itself knows, which is all there is on the first day. */
function SteamTotals({ full }: { full: boolean }) {
	const list = useMemo(steamTotals, []);
	const sum = (pick: (item: (typeof list)[number]) => number) => list.reduce((total, item) => total + pick(item) * 60, 0);
	const recent = sum((item) => item.recent);
	const all = sum((item) => item.minutes);
	if (!list.length) return null;
	const pick = recent ? 'recent' : 'minutes';
	const top = [...list].filter((item) => item[pick]).sort((a, b) => b[pick] - a[pick]).slice(0, 5);
	return (
		<div className="pth-card">
			<div style={{ color: '#fff', fontSize: '15px' }}>Steam's own totals</div>
			<div>
				{duration(recent)} in the last two weeks, {duration(all)} all time
			</div>
			{full && top.length > 0 && (
				<>
					<div className="pth-muted" style={{ margin: '10px 0 2px' }}>
						{recent ? 'Most played in the last two weeks' : 'Most played of all time'}
					</div>
					<GameRows rows={top.map((item) => ({ key: item.app, name: item.name, seconds: item[pick] * 60 }))} total={recent || all} />
				</>
			)}
		</div>
	);
}

export function History({ watcher }: { watcher: Watcher }) {
	const [version, refresh] = useReducer((n: number) => n + 1, 0);
	const [range, setRange] = useState<RangeKey>('30');
	const [back, setBack] = useState(0);
	const [chosenUnit, setUnit] = useState<Unit>();
	const [view, setView] = useState<'chart' | 'table'>('chart');
	const [busy, setBusy] = useState(false);
	const slots = useMemo(() => new Slots(COLORS.length), []);
	const firstDay = useMemo(firstWeekday, []);

	useEffect(() => {
		const stop = watcher.subscribe(refresh);
		watcher.check();
		refresh();
		return stop;
	}, [watcher]);

	const records = useMemo(() => watcher.records(), [watcher, version]);

	if (!watcher.recorder) {
		const message = {
			loading: 'Loading your playtime…',
			ready: 'Loading your playtime…',
			'signed-out': 'Waiting for Steam to finish signing in…',
			restart: 'Playtime History needs a full restart: choose Steam > Exit, then open Steam again.',
			unreadable: "Your playtime history couldn't be read, so nothing is being recorded. Check that Documents\\Steam Playtime History can be opened. This page tries again every few seconds.",
		}[watcher.status];
		return (
			<div className="pth" role="status">
				<style>{STYLE}</style>
				{message}
			</div>
		);
	}

	const now = Date.now();
	const since = watcher.recorder.since;
	const first = Math.min(since, records[0]?.start ?? since, now);
	const [from, to] = rangeOf(range, back, first, now);
	const tooMany = (unit: Unit) => countBars(from, to, unit, firstDay) > MOST_BARS;
	const unit = chosenUnit && !tooMany(chosenUnit) ? chosenUnit : usualUnit(range, from, to);
	const bars = buckets(records, from, to, unit, firstDay);
	const games = gameTotals(records, from, to);
	const total = games.reduce((sum, game) => sum + game.seconds, 0);
	const unseen = bars.reduce((sum, b) => sum + b.unseen, 0);
	const days = recordedDays(from, to, first, now);

	const top = games.slice(0, COLORS.length);
	const slotOf = slots.assign(top.map((game) => game.app));
	const series: Series[] = [...top]
		.sort((a, b) => slotOf.get(a.app)! - slotOf.get(b.app)!)
		.map((game) => ({ key: String(game.app), label: game.game, color: COLORS[slotOf.get(game.app)!], seconds: (b) => b.apps.get(game.app) ?? 0 }));
	if (games.length > top.length)
		series.push({
			key: 'other',
			label: 'Other',
			color: OTHER,
			seconds: (b) => [...b.apps].reduce((sum, [app, seconds]) => (slotOf.has(app) ? sum : sum + seconds), 0),
		});

	const exportCsv = async () => {
		setBusy(true);
		try {
			const { code, name } = await watcher.exportCsv(toCsv(records));
			notify('Playtime History', code === 'ok' ? `Saved ${name} in Documents, in Steam Playtime History` : "The CSV file couldn't be saved. Check that there is free disk space");
		} catch (error) {
			console.error('[Playtime History] Export failed:', String(error));
			notify('Playtime History', "The CSV file couldn't be saved");
		}
		setBusy(false);
	};

	const askDelete = (anchor: HTMLElement) =>
		openDialog(
			<ConfirmModal
				strTitle="Delete your playtime history?"
				strDescription="This moves everything recorded for this Steam account to the Recycle Bin and starts again from now. Steam's own totals don't change, and CSV files you exported stay where they are."
				strOKButtonText="Delete history"
				onOK={async () => {
					let code = 'failed';
					try {
						code = await watcher.deleteHistory();
					} catch (error) {
						console.error('[Playtime History] Delete failed:', String(error));
					}
					notify('Playtime History', code === 'ok' ? 'History moved to the Recycle Bin. Recording starts again from now' : DELETE_TEXT[code] ?? "The history couldn't be deleted");
					refresh();
				}}
			/>,
			anchor,
			'Delete playtime history',
			520,
			320,
		);

	const button = { width: 'auto', minWidth: 0, flex: 'none', padding: '0 16px' };
	const newest = fullDate(to - 1);
	return (
		<div className="pth">
			<style>{STYLE}</style>
			<div>Recording since {fullDate(since)}</div>
			<div className="pth-muted">Play before then isn't in the chart, because Steam only keeps totals. Everything stays on this PC.</div>
			{watcher.saveFailed && (
				<div role="alert" style={{ color: '#e5b143', marginTop: '8px' }}>
					New playtime couldn't be saved to Documents\Steam Playtime History. It's kept until Steam closes, and saving is tried again every minute.
				</div>
			)}
			{watcher.damaged > 0 && (
				<div style={{ color: '#e5b143', marginTop: '8px' }}>
					{watcher.damaged === 1 ? '1 damaged entry was' : `${watcher.damaged} damaged entries were`} skipped. The rest of your history is fine.
				</div>
			)}

			{records.length === 0 ? (
				<>
					<div className="pth-card">
						<div style={{ color: '#fff', fontSize: '15px' }}>Nothing recorded yet</div>
						<div>Play something and it will show up here within a minute or so. Until then, here is what Steam knows.</div>
					</div>
					<SteamTotals full />
				</>
			) : (
				<>
					<div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 12px', alignItems: 'center', margin: '16px 0 12px' }}>
						<Pick
							label="Range"
							options={RANGES}
							value={range}
							onPick={(key) => {
								setRange(key);
								setBack(0);
								setUnit(undefined);
							}}
						/>
						<Pick label="One bar for each" options={UNITS.map(([key, name]) => [key, name, tooMany(key)])} value={unit} onPick={(key: Unit) => setUnit(key)} />
						<Pick
							label="Show as"
							options={[
								['chart', 'Chart'],
								['table', 'Table'],
							]}
							value={view}
							onPick={(key: 'chart' | 'table') => setView(key)}
						/>
					</div>
					<div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
						<Tile label="Total" value={duration(total)} note={unseen >= 60 ? `${duration(unseen)} not seen live` : undefined} />
						<Tile label="Average per day" value={days ? duration(total / days) : 'None'} note={`over ${days} recorded ${days === 1 ? 'day' : 'days'}`} />
						<Tile label="Most played" value={games[0]?.game ?? 'Nothing'} note={games[0] && duration(games[0].seconds)} />
					</div>
					<div className="pth-card">
						<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 8px', marginBottom: '8px' }}>
							<div style={{ flex: '1 1 150px', minWidth: 0, color: '#fff' }}>
								Hours played per {unit}, {fullDate(from)} to {newest}
							</div>
							{range !== 'all' && (
								<>
									<button type="button" className="pth-pick" disabled={from <= first} onClick={() => setBack(back + 1)}>
										Earlier
									</button>
									<button type="button" className="pth-pick" disabled={!back} onClick={() => setBack(back - 1)}>
										Later
									</button>
								</>
							)}
						</div>
						{view === 'chart' ? (
							<>
								<Chart key={`${range} ${back} ${unit}`} buckets={bars} series={series} unit={unit} />
								{series.length > 1 && (
									<div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', marginTop: '10px' }}>
										{series.map((s) => (
											<span key={s.key} style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
												<span style={{ width: '10px', height: '10px', borderRadius: '2px', background: s.color, flex: 'none' }} />
												<span className="pth-cut">{s.label}</span>
											</span>
										))}
									</div>
								)}
							</>
						) : (
							<div className="pth-scroll" tabIndex={0} role="group" aria-label="Playtime table">
								<table>
									<thead>
										<tr>
											<th scope="col">{UNITS.find(([key]) => key === unit)![1]}</th>
											<th scope="col">Total</th>
											{series.map((s) => (
												<th key={s.key} scope="col" title={s.label}>
													{s.label}
												</th>
											))}
											<th scope="col">Not seen live</th>
										</tr>
									</thead>
									<tbody>
										{[...bars].reverse().map((b) => (
											<tr key={b.start}>
												<th scope="row">{periodName(b, unit)}</th>
												<td style={{ color: '#fff' }}>{duration(b.total)}</td>
												{series.map((s) => (
													<td key={s.key}>{duration(s.seconds(b))}</td>
												))}
												<td>{duration(b.unseen)}</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						)}
						{unseen >= 60 && (
							<div className="pth-muted" style={{ marginTop: '10px' }}>
								"Not seen live" is time Steam added to its totals while this plugin wasn't watching, such as play on another PC. Steam doesn't say exactly when, so it is
								spread evenly between two checks.
							</div>
						)}
					</div>
					{games.length > 0 && (
						<div className="pth-card">
							<div style={{ color: '#fff', fontSize: '15px' }}>Most played in this range</div>
							<GameRows rows={games.slice(0, LISTED).map((game) => ({ key: game.app, name: game.game, seconds: game.seconds }))} total={total} />
							{games.length > LISTED && <div className="pth-muted">and {games.length - LISTED} more</div>}
						</div>
					)}
					<SteamTotals full={false} />
				</>
			)}

			<div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', marginTop: '16px' }}>
				<DialogButton style={button} disabled={busy || !records.length} onClick={exportCsv}>
					Export as CSV
				</DialogButton>
				<DialogButton style={button} onClick={() => openFolder(watcher.folder)}>
					Open folder
				</DialogButton>
				<DialogButton style={button} disabled={!records.length} onClick={(event: any) => askDelete(event.currentTarget as HTMLElement)}>
					Delete history
				</DialogButton>
			</div>
		</div>
	);
}
