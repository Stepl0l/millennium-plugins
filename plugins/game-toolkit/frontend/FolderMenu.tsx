import { Menu, MenuItem, MenuSeparator } from 'millennium';
import { useEffect, useState } from 'react';
import { LaunchMenu } from './LaunchMenu';
import { notify } from './message';
import { SavesMenu } from './SavesMenu';
import { listScreenshotGames } from './screenshots';
import { accountId, appName, openFolder, openScreenshots, openWiki } from './steam';
import { useNeedsRestart } from './version';
import { openDialog } from './dialog';
import { describeVolume } from './volume';
import { VolumeEditor } from './VolumeEditor';

interface DataFolders {
	status: 'ok' | 'unlisted' | 'error';
	reason?: string;
	saves?: string[];
	configs?: string[];
}

const EMPTY_TEXT = {
	ok: 'No save or config folders found',
	unlisted: 'Not found on PCGamingWiki',
	error: "Couldn't look up saves and config",
};

function label(kind: string, path: string, all: string[]): string {
	return all.length > 1 ? `${kind}: ${path.split('\\').slice(-2).join('\\')}` : `${kind} folder`;
}

async function showScreenshots(appId: number) {
	// Steam does nothing at all for a game without screenshots, so say so instead.
	const games = await listScreenshotGames().then((reply) => reply.games, () => undefined);
	if (games && !games.includes(String(appId))) return notify(appName(appId), 'No Steam screenshots for this game yet');
	openScreenshots(appId);
}

export function FolderMenu({ appId, anchor }: { appId: number; anchor: HTMLElement }) {
	const [install, setInstall] = useState<string>();
	const restart = useNeedsRestart();
	const [data, setData] = useState<DataFolders>();

	useEffect(() => {
		let open = true;
		backend
			.get_install_folder(appId)
			.catch(() => '')
			.then((path: string) => open && setInstall(path));
		backend
			.get_data_folders(appId, appName(appId), accountId())
			// Millennium may hand back JSON text or an already parsed object.
			.then((reply: unknown) => (typeof reply === 'string' ? JSON.parse(reply) : reply) as DataFolders)
			.catch((error: unknown): DataFolders => {
				console.error('[Game Toolkit] Lookup failed:', error);
				return { status: 'error', reason: String((error as Error)?.message ?? error) };
			})
			.then((reply: DataFolders) => open && setData(reply));
		return () => {
			open = false;
		};
	}, [appId]);

	const saves = data?.saves ?? [];
	const configs = data?.configs ?? [];

	return (
		<Menu label="Game Toolkit">
			{restart && <MenuItem disabled>Exit and reopen Steam to finish updating Toolkit</MenuItem>}
			{restart && <MenuSeparator />}
			<MenuItem disabled={!install} onClick={() => install && openFolder(install)}>
				{install === '' ? 'Not installed' : 'Install folder'}
			</MenuItem>
			{saves.map((path) => (
				<MenuItem key={`s${path}`} onClick={() => openFolder(path)}>
					{label('Saves', path, saves)}
				</MenuItem>
			))}
			{configs.map((path) => (
				<MenuItem key={`c${path}`} onClick={() => openFolder(path)}>
					{label('Config', path, configs)}
				</MenuItem>
			))}
			{!data && <MenuItem disabled>Finding saves and config…</MenuItem>}
			{data && !saves.length && !configs.length && (
				<MenuItem disabled>
					{EMPTY_TEXT[data.status]}
					{data.reason && <div style={{ fontSize: '11px', maxWidth: '260px', whiteSpace: 'normal' }}>{data.reason}</div>}
				</MenuItem>
			)}
			<MenuItem onClick={() => showScreenshots(appId)}>Screenshots</MenuItem>
			<MenuSeparator />
			<SavesMenu appId={appId} anchor={anchor} />
			<MenuSeparator />
			<LaunchMenu appId={appId} anchor={anchor} />
			<MenuSeparator />
			<MenuItem onClick={() => openDialog(<VolumeEditor appId={appId} />, anchor, 'Starting volume', 560, 380)}>
				Starting volume: {describeVolume(appId)}…
			</MenuItem>
			<MenuSeparator />
			<MenuItem onClick={() => openWiki(appId)}>PCGamingWiki</MenuItem>
		</Menu>
	);
}
