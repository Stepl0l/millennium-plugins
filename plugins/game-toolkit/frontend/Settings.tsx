import { DialogButton, ToggleField } from 'millennium';
import { useEffect, useRef, useState } from 'react';
import { autoBackup, backUp, listGames, resultText } from './saves';
import { VolumeSettings } from './VolumeEditor';
import { ScreenshotSettings } from './ScreenshotSettings';
import { openFolder } from './steam';

interface Result {
	appid: number;
	name: string;
	code: string;
}

const PAUSE_MS = 300; // Be gentle with PCGamingWiki between games.
const SAFE = ['ok', 'unchanged'];
const NOTHING = ['no-saves', 'empty'];
const muted = { color: '#8f98a0', fontSize: '12px', lineHeight: '17px' };
const button = { width: 'auto', minWidth: 0, flex: 'none', padding: '0 16px' };

export function Settings() {
	const [automatic, setAutomatic] = useState(autoBackup.get());
	const [results, setResults] = useState<Result[]>([]);
	const [progress, setProgress] = useState<string>();
	const [finished, setFinished] = useState(false);
	const [folder, setFolder] = useState<string>();
	const open = useRef(true);

	const refresh = async () => {
		const reply = await listGames();
		if (open.current) setFolder(reply.started ? reply.folder : undefined);
		return reply.games;
	};

	useEffect(() => {
		open.current = true;
		refresh().catch((error) => console.error('[Game Toolkit] Could not list games:', error));
		return () => {
			open.current = false;
		};
	}, []);

	const backUpAll = async () => {
		setResults([]);
		setFinished(false);
		setProgress('Finding your games…');
		try {
			const games = await refresh();
			for (const [index, game] of games.entries()) {
				if (!open.current) return;
				setProgress(`Backing up ${index + 1} of ${games.length}: ${game.name}`);
				const code = await backUp(game.appid, 'manual', game.name);
				setResults((list) => [...list, { ...game, code }]);
				await new Promise((done) => setTimeout(done, PAUSE_MS));
			}
			await refresh();
			setFinished(true);
		} catch (error) {
			setProgress(`Something went wrong: ${(error as Error)?.message ?? error}`);
			return;
		}
		setProgress(undefined);
	};

	const count = (codes: string[]) => results.filter((result) => codes.includes(result.code)).length;
	const failed = results.length - count(SAFE) - count(NOTHING);
	const summary = [
		`${count(SAFE)} backed up`,
		`${count(NOTHING)} with nothing found`,
		...(failed ? [`${failed} not backed up`] : []),
	].join(', ');
	const order = (code: string) => (SAFE.includes(code) ? 1 : NOTHING.includes(code) ? 2 : 0);
	const color = (code: string) => ['#e5b143', '#a3cf06', '#8f98a0'][order(code)];

	return (
		<div style={{ padding: '4px 0 24px' }}>
			<ToggleField
				label="Back up saves and settings automatically"
				description="Copies them before and after you play, if they changed. Looks up the game's name on PCGamingWiki and keeps the last 10 automatic copies."
				checked={automatic}
				onChange={(on: boolean) => {
					autoBackup.set(on);
					setAutomatic(on);
				}}
			/>
			<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px', marginTop: '16px' }}>
				<div style={{ flex: '1 1 150px', minWidth: 0 }}>
					<div style={{ color: '#fff', fontSize: '15px' }}>All saves and settings</div>
					<div style={muted}>{progress ?? (finished ? summary : 'Saved in Documents, in Game Toolkit Backups')}</div>
				</div>
				{folder && (
					<DialogButton style={button} onClick={() => openFolder(folder)}>
						Open folder
					</DialogButton>
				)}
				<DialogButton style={button} disabled={!!progress && !progress.startsWith('Something')} onClick={backUpAll}>
					Back up all
				</DialogButton>
			</div>
			{[...results]
				.sort((a, b) => order(a.code) - order(b.code))
				.map((result) => (
					<div
						key={result.appid}
						style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 12px', padding: '7px 0', marginTop: '6px', borderTop: '1px solid #ffffff14', fontSize: '13px' }}
					>
						<span style={{ flex: '1 1 150px', minWidth: 0, color: '#dcdedf' }}>{result.name}</span>
						<span style={{ color: color(result.code) }}>{resultText(result.code)}</span>
					</div>
				))}
			{finished && count(NOTHING) > 0 && (
				<div style={{ ...muted, marginTop: '12px' }}>
					Many online games keep saves on their own servers. For others, open the game's page and use Toolkit, then Choose save folder.
				</div>
			)}
			<ScreenshotSettings />
			<VolumeSettings />
		</div>
	);
}
