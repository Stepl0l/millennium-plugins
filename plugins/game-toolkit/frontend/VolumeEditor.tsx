import { ConfirmModal, DialogButton, ToggleField } from 'millennium';
import { useState } from 'react';
import { appName } from './steam';
import { applyNow, describe, type Level, levelForAll, ownLevel, remembers, setLevelForAll, setOwnLevel, setRemembers } from './volume';

const DEFAULT = 30;
const muted = { color: '#8f98a0', fontSize: '12px', lineHeight: '17px' };

function Slider({ value, onChange }: { value: number; onChange: (value: number) => void }) {
	return (
		<label style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '12px', color: '#fff', fontSize: '14px' }}>
			<input
				type="range"
				min={0}
				max={100}
				step={5}
				value={value}
				aria-label="Starting volume"
				onChange={(event) => onChange(Number(event.target.value))}
				style={{ flex: '1 1 0', minWidth: 0, accentColor: 'var(--gd-accent, #1a9fff)' }}
			/>
			<span style={{ width: '44px', textAlign: 'right' }}>{value}%</span>
		</label>
	);
}

/** One game's starting volume. `closeModal` is supplied by Steam. */
export function VolumeEditor({ appId, closeModal }: { appId: number; closeModal?: () => void }) {
	const [level, setLevel] = useState<Level | undefined>(() => ownLevel(appId));
	const all = levelForAll();
	const choices: [string, boolean, () => void][] = [
		[`Same as all games (${describe(all)})`, level === undefined, () => setLevel(undefined)],
		["Don't change", level === null, () => setLevel(null)],
		['Choose a level', typeof level === 'number', () => setLevel((now) => (typeof now === 'number' ? now : (all ?? DEFAULT)))],
	];
	return (
		<ConfirmModal
			strTitle={`${appName(appId)} starting volume`}
			strOKButtonText="Save"
			onOK={() => {
				setOwnLevel(appId, level);
				applyNow(appId);
			}}
			onCancel={closeModal}
			closeModal={closeModal}
		>
			<div style={{ ...muted, marginBottom: '12px' }}>
				Sets the game's level in Windows' volume mixer when it starts making sound. You can still change it while you play.
			</div>
			<div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
				{choices.map(([label, on, pick]) => (
					<DialogButton
						key={label}
						aria-pressed={on}
						style={{ width: 'auto', minWidth: 0, flex: 'none', padding: '0 14px', boxShadow: on ? 'inset 0 0 0 2px var(--gd-accent, #66c0f4)' : 'none' }}
						onClick={pick}
					>
						{label}
					</DialogButton>
				))}
			</div>
			{typeof level === 'number' && <Slider value={level} onChange={setLevel} />}
		</ConfirmModal>
	);
}

/** The starting volume for every game, on the plugin's own page. */
export function VolumeSettings() {
	const [level, setLevel] = useState<Level>(levelForAll);
	const [remember, setRemember] = useState(remembers);
	const change = (value: Level) => {
		setLevelForAll(value);
		setLevel(value);
	};
	return (
		<div style={{ marginTop: '28px' }}>
			<ToggleField
				label="Start games at a set volume"
				description="Turns each game down or up in Windows' volume mixer when it starts making sound. For one game, use Toolkit on its page."
				checked={level !== null}
				onChange={(on: boolean) => change(on ? DEFAULT : null)}
			/>
			{level !== null && <Slider value={level} onChange={change} />}
			<div style={{ marginTop: '16px' }}>
				<ToggleField
					label="Remember volume changes"
					description="If you change a game's level in Windows' volume mixer while you play, it starts at that level next time."
					checked={remember}
					onChange={(on: boolean) => {
						setRemembers(on);
						setRemember(on);
					}}
				/>
			</div>
		</div>
	);
}
