import { DialogButton, ToggleField } from 'millennium';
import { useEffect, useState } from 'react';
import { enabled, minimumDays } from './store';
import { needsRestart } from './version';
import { recheck } from './watcher';

const CHOICES = [
	[0, 'Any time'],
	[1, '1 day'],
	[3, '3 days'],
	[7, '7 days'],
	[14, '14 days'],
	[30, '30 days'],
] as const;
const muted = { color: '#8f98a0', fontSize: '12px', lineHeight: '17px' };

export function Settings() {
	const [on, setOn] = useState(enabled.get());
	const [days, setDays] = useState(minimumDays.get());
	const [restart, setRestart] = useState(false);

	useEffect(() => {
		let open = true;
		needsRestart().then((needed) => open && setRestart(needed));
		return () => {
			open = false;
		};
	}, []);

	return (
		<div style={{ padding: '4px 0 24px' }}>
			{restart && (
				<div style={{ color: '#e5b143', fontSize: '13px', marginBottom: '12px' }}>
					What Changed needs a full restart: choose Steam &gt; Exit, then open Steam again
				</div>
			)}
			<ToggleField
				label="Show updates you missed"
				description="Adds an item to a game's page when it was updated since you last played. It stays until you have looked at the list."
				checked={on}
				onChange={(value: boolean) => {
					enabled.set(value);
					setOn(value);
					recheck();
				}}
			/>
			<div style={{ color: '#fff', fontSize: '15px', marginTop: '16px' }}>Only after a break of at least</div>
			<div style={muted}>Games you played more recently than this show nothing</div>
			<div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '10px' }}>
				{CHOICES.map(([value, label]) => (
					<DialogButton
						key={value}
						disabled={!on}
						aria-pressed={value === days}
						style={{
							width: 'auto',
							minWidth: 0,
							flex: 'none',
							padding: '0 14px',
							boxShadow: value === days ? 'inset 0 0 0 2px var(--gd-accent, var(--gr-accent-text, #66c0f4))' : 'none',
						}}
						onClick={() => {
							minimumDays.set(value);
							setDays(value);
							recheck();
						}}
					>
						{label}
					</DialogButton>
				))}
			</div>
			<div style={{ ...muted, marginTop: '16px' }}>
				Updates come from the developer's posts on Steam. When you open a game's page, only that game's number is sent to Steam's public news service.
			</div>
		</div>
	);
}
