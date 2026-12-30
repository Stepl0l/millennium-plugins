import { DialogButton, ToggleField } from 'millennium';
import { useEffect, useState } from 'react';
import { autoCopy, copyGame, listScreenshotGames } from './screenshots';
import { openFolder } from './steam';

const button = { width: 'auto', minWidth: 0, flex: 'none', padding: '0 16px' };

export function ScreenshotSettings() {
	const [automatic, setAutomatic] = useState(autoCopy.get());
	const [folder, setFolder] = useState<string>();
	const [busy, setBusy] = useState(false);
	const [status, setStatus] = useState('Saved in Pictures, in Steam Screenshots, with a folder for each game');

	const refresh = async () => {
		const reply = await listScreenshotGames();
		setFolder(reply.started ? reply.folder : undefined);
		return reply.games;
	};

	useEffect(() => {
		refresh().catch((error) => console.error('[Game Toolkit] Could not list screenshots:', error));
	}, []);

	const copyAll = async () => {
		setBusy(true);
		try {
			const games = await refresh();
			let copied = 0;
			let failed = 0;
			let full = false;
			for (const [index, game] of games.entries()) {
				setStatus(`Copying game ${index + 1} of ${games.length}…`);
				const result = await copyGame(game, false);
				copied += result.copied;
				if (result.code !== 'ok') failed++;
				full ||= result.code === 'no-space';
			}
			await refresh();
			const done = copied ? `${copied} copied` : failed ? 'Nothing copied' : 'Everything is already copied';
			const problem = full ? '. Not enough free disk space' : `. Couldn't copy every screenshot from ${failed} ${failed === 1 ? 'game' : 'games'}`;
			setStatus(failed ? done + problem : done);
		} catch (error) {
			setStatus(`Something went wrong: ${(error as Error)?.message ?? error}`);
		}
		setBusy(false);
	};

	return (
		<div style={{ marginTop: '24px' }}>
			<ToggleField
				label="Copy new screenshots to Pictures"
				description="Each screenshot you take is also saved in a folder named after its game. Steam keeps the original."
				checked={automatic}
				onChange={(on: boolean) => {
					autoCopy.set(on);
					setAutomatic(on);
				}}
			/>
			<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px', marginTop: '16px' }}>
				<div style={{ flex: '1 1 150px', minWidth: 0 }}>
					<div style={{ color: '#fff', fontSize: '15px' }}>All screenshots</div>
					<div style={{ color: '#8f98a0', fontSize: '12px', lineHeight: '17px' }}>{status}</div>
				</div>
				{folder && (
					<DialogButton style={button} onClick={() => openFolder(folder)}>
						Open folder
					</DialogButton>
				)}
				<DialogButton style={button} disabled={busy} onClick={copyAll}>
					Copy all now
				</DialogButton>
			</div>
		</div>
	);
}
