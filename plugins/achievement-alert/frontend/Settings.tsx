import { DialogButton, ToggleField } from 'millennium';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { check, load, markSeen, messages, useView } from './checker';
import { gameSize, itemTitle, newText, type Alert } from './core';
import { openGame } from './steam';

const PAGE_SIZE = 50;
const accent = 'var(--gd-accent, var(--gr-accent-text, #66c0f4))';
const muted: CSSProperties = { color: '#8f98a0', fontSize: '12px', lineHeight: '17px' };
const button: CSSProperties = { width: 'auto', minWidth: 0, flex: 'none', padding: '0 16px' };
const row: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px' };
const line: CSSProperties = { borderTop: '1px solid #ffffff14', padding: '10px 0' };
const link: CSSProperties = { background: 'none', border: 0, padding: 0, font: 'inherit', color: '#fff', cursor: 'pointer', textAlign: 'left' };

const day = (time: number) => new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
	return (
		<div style={{ marginTop: '24px' }}>
			<div style={{ ...row, minHeight: '32px', marginBottom: '6px' }}>
				<div style={{ flex: '1 1 150px', color: '#fff', fontSize: '15px' }}>{title}</div>
				{action}
			</div>
			{children}
		</div>
	);
}

function AlertRow({ alert }: { alert: Alert }) {
	const unnamed = alert.count - alert.items.length;
	return (
		<div style={{ ...line, opacity: alert.seen ? 0.7 : 1 }}>
			<div style={row}>
				<div style={{ flex: '1 1 150px', minWidth: 0 }}>
					<button style={{ ...link, fontSize: '14px' }} title="Open the game's page" onClick={() => openGame(alert.appid)}>
						{alert.name || `Game ${alert.appid}`}
					</button>
					<div style={{ ...muted, color: alert.seen ? muted.color : accent }}>
						{newText(alert.count)}, found {day(alert.found)}
					</div>
				</div>
				{!alert.seen && (
					<DialogButton style={button} onClick={() => markSeen(alert.id)}>
						Mark as seen
					</DialogButton>
				)}
			</div>
			{alert.items.map((item) => (
				<div key={item.id} style={{ margin: '6px 0 0 12px', fontSize: '13px', color: '#dcdedf' }}>
					{itemTitle(item)}
					{item.description && <div style={muted}>{item.description}</div>}
				</div>
			))}
			{unnamed > 0 && <div style={{ ...muted, margin: '6px 0 0 12px' }}>Steam has not listed {alert.items.length ? 'the rest' : 'their names'} yet.</div>}
		</div>
	);
}

export function Settings() {
	const { state, folder, progress, note, problem } = useView();
	const [on, setOn] = useState(messages.get());
	const [shown, setShown] = useState(PAGE_SIZE);
	useEffect(() => {
		load();
	}, []);

	const games = Object.entries(state.games).sort(([, a], [, b]) => a.name.localeCompare(b.name));
	const waiting = Object.keys(state.waiting).length;
	const unseen = state.alerts.filter((alert) => !alert.seen).length;

	return (
		<div style={{ padding: '4px 0 24px' }}>
			<ToggleField
				label="Show a message when a finished game gets new achievements"
				description="When this is off, new achievements are still listed here."
				checked={on}
				onChange={(value: boolean) => {
					messages.set(value);
					setOn(value);
				}}
			/>
			<div style={{ ...row, marginTop: '16px' }}>
				<div style={{ flex: '1 1 150px', minWidth: 0 }}>
					<div style={{ color: '#fff', fontSize: '15px' }}>Check finished games</div>
					<div style={muted} role="status">
						{progress ?? note ?? 'Runs by itself shortly after Steam starts, then every few hours.'}
					</div>
				</div>
				<DialogButton style={button} disabled={!!progress} onClick={() => check(true)}>
					Check now
				</DialogButton>
			</div>
			{problem && <div style={{ ...muted, color: '#e5b143', marginTop: '10px' }}>{problem}</div>}

			<Section
				title="New achievements"
				action={
					unseen > 1 && (
						<DialogButton style={button} onClick={() => markSeen()}>
							Mark all as seen
						</DialogButton>
					)
				}
			>
				{state.alerts.length ? (
					state.alerts.map((alert) => <AlertRow key={alert.id} alert={alert} />)
				) : (
					<div style={muted}>None found so far.</div>
				)}
			</Section>

			<Section title={`Finished games being followed (${games.length})`}>
				<div style={{ ...muted, marginBottom: '8px' }}>
					This can only notice achievements added after a game joined this list. Anything added before that is not shown.
				</div>
				{games.slice(0, shown).map(([appid, game]) => (
					<div key={appid} style={{ ...line, ...row, padding: '7px 0', fontSize: '13px' }}>
						<button style={{ ...link, flex: '1 1 150px', minWidth: 0 }} title="Open the game's page" onClick={() => openGame(Number(appid))}>
							{game.name || `Game ${appid}`}
						</button>
						<span style={muted}>
							{gameSize(game)} achievements, since {day(game.since)}
						</span>
					</div>
				))}
				{games.length > shown && (
					<DialogButton style={{ ...button, marginTop: '10px' }} onClick={() => setShown(shown + PAGE_SIZE)}>
						Show more
					</DialogButton>
				)}
				{!games.length && <div style={muted}>None yet. Games you have at 100% are added during a check.</div>}
				{waiting > 0 && (
					<div style={{ ...muted, marginTop: '10px' }}>
						{waiting === 1 ? '1 more finished game is' : `${waiting} more finished games are`} waiting: Steam's numbers for{' '}
						{waiting === 1 ? 'it do' : 'them do'} not agree yet. A later check will try again.
					</div>
				)}
				{folder && games.length > 0 && <div style={{ ...muted, marginTop: '10px' }}>Saved in {folder}</div>}
			</Section>
		</div>
	);
}
