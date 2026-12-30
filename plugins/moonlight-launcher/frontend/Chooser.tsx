import { ConfirmModal, TextField } from 'millennium';
import { useState } from 'react';
import { byLikeness, findMatch } from './match';
import { notify } from './message';
import { describe, setMatch, State } from './moonlight';
import { appName } from './steam';
import { muted } from './ui';

const SHOWN = 100;

/** Picks which entry of the gaming PC's list belongs to a game. `closeModal` is supplied by Steam. */
export function Chooser({ appId, state, closeModal }: { appId: number; state: State; closeModal?: () => void }) {
	const name = appName(appId);
	const saved = state.matches[appId] ?? '';
	const [picked, setPicked] = useState(state.apps.includes(saved) ? saved : '');
	const [filter, setFilter] = useState('');
	const automatic = findMatch(name, state.apps);
	const found = byLikeness(name, state.apps).filter((app) => app.toLowerCase().includes(filter.trim().toLowerCase()));

	const save = async () => {
		const reply = await setMatch(appId, picked);
		if (reply.code !== 'ok') return notify(name, `Your choice wasn't saved. ${describe(reply, state.host)}`);
		notify(name, picked ? `Moonlight will start "${picked}" for this game.` : 'Moonlight will look for this game by its name.');
	};
	const row = (value: string, label: string) => (
		<label key={value || '(automatic)'} style={{ display: 'flex', gap: '10px', alignItems: 'center', padding: '6px 4px', cursor: 'pointer', color: '#dcdedf' }}>
			<input type="radio" name="moonlight-entry" checked={picked === value} onChange={() => setPicked(value)} />
			<span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{label}</span>
		</label>
	);

	return (
		<ConfirmModal strTitle={`What should start for ${name}?`} strOKButtonText="Save" onOK={save} onCancel={closeModal} closeModal={closeModal}>
			<div style={{ ...muted, marginBottom: '10px' }}>These are the entries in Sunshine on {state.host}. The most similar names come first.</div>
			{state.apps.length > 12 && <TextField label="Search" value={filter} onChange={(event) => setFilter(event.target.value)} />}
			<div style={{ maxHeight: '260px', overflowY: 'auto', marginTop: '8px' }}>
				{row('', automatic ? `Find it by name (finds "${automatic}")` : 'Find it by name (not in the list now)')}
				{found.slice(0, SHOWN).map((app) => row(app, app))}
				{found.length > SHOWN && <div style={muted}>{found.length - SHOWN} more. Search to find them.</div>}
				{!found.length && <div style={muted}>Nothing in the list has that name.</div>}
			</div>
			{state.apps.some((app) => app.includes('?')) && (
				<div style={{ ...muted, marginTop: '8px' }}>
					Moonlight shows a question mark for letters it can't write here. If such an entry won't start, rename it in Sunshine using plain letters.
				</div>
			)}
		</ConfirmModal>
	);
}
