import { ConfirmModal, DialogButton, TextField } from 'millennium';
import { useState } from 'react';
import { findActive, Profile, problemWith, saveProfiles, uniqueName } from './profiles';
import { notify } from './message';
import { appName, writeLaunchOptions } from './steam';

interface Row extends Profile {
	key: number;
	inUse?: boolean;
}

let nextKey = 1;

function startingRows(profiles: Profile[], current: string): Row[] {
	const active = findActive(profiles, current);
	const rows: Row[] = profiles.map((profile) => ({ ...profile, key: nextKey++, inUse: profile === active }));
	if (!active && current.trim()) rows.push({ key: nextKey++, name: uniqueName('My options', profiles), options: current, inUse: true });
	return rows.length ? rows : [{ key: nextKey++, name: '', options: '' }];
}

/** `closeModal` is supplied by Steam. */
export function ProfileEditor(props: { appId: number; profiles: Profile[]; current: string; closeModal?: () => void }) {
	const { appId, profiles, current, closeModal } = props;
	const [rows, setRows] = useState(() => startingRows(profiles, current));
	const change = (key: number, update: Partial<Row>) => setRows((list) => list.map((row) => (row.key === key ? { ...row, ...update } : row)));
	const filled = rows.filter((row) => row.name.trim() || row.options.trim());
	const problem = problemWith(filled);

	const save = async () => {
		const list = filled.map(({ name, options }) => ({ name: name.trim(), options: options.trim() }));
		if (!(await saveProfiles(appId, list).catch(() => false))) {
			return notify(appName(appId), "Your launch profiles couldn't be saved.");
		}
		// Editing the profile in use should change what the game actually launches with.
		const used = filled.find((row) => row.inUse);
		if (used && used.options.trim() !== current.trim() && !(await writeLaunchOptions(appId, used.options.trim()).catch(() => false))) {
			return notify(appName(appId), "Profiles saved, but Steam didn't confirm the new launch options. Check the game's Properties.");
		}
		notify(appName(appId), 'Launch profiles saved');
	};

	return (
		<ConfirmModal
			strTitle={`${appName(appId)} launch profiles`}
			strOKButtonText="Save"
			bOKDisabled={!!problem}
			onOK={save}
			onCancel={closeModal}
			closeModal={closeModal}
		>
			<div style={{ color: '#8f98a0', fontSize: '13px', marginBottom: '12px' }}>
				Enter the same text you would use in the game's Properties. Leave the options empty to launch normally.
			</div>
			{rows.map((row) => (
				<div key={row.key} style={{ display: 'flex', alignItems: 'flex-end', gap: '10px', marginBottom: '10px' }}>
					<div style={{ flex: '1 1 0', minWidth: 0 }}>
						<TextField label={row.inUse ? 'Name (in use)' : 'Name'} value={row.name} onChange={(event) => change(row.key, { name: event.target.value })} />
					</div>
					<div style={{ flex: '2 1 0', minWidth: 0 }}>
						<TextField
							label="Launch options"
							spellCheck={false}
							value={row.options}
							onChange={(event) => change(row.key, { options: event.target.value })}
						/>
					</div>
					<DialogButton
						style={{ width: 'auto', minWidth: 0, flex: 'none', padding: '0 12px' }}
						onClick={() => setRows((list) => list.filter((other) => other.key !== row.key))}
					>
						Delete
					</DialogButton>
				</div>
			))}
			<DialogButton
				style={{ width: 'auto', padding: '0 16px' }}
				onClick={() => setRows((list) => [...list, { key: nextKey++, name: '', options: '' }])}
			>
				Add profile
			</DialogButton>
			{problem && <div style={{ color: '#e5b143', fontSize: '13px', marginTop: '10px' }}>{problem}</div>}
		</ConfirmModal>
	);
}
