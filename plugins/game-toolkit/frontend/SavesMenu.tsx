import { ConfirmModal, MenuGroup, MenuItem, MenuSeparator } from 'millennium';
import { useEffect, useState } from 'react';
import { openDialog } from './dialog';
import { notify } from './message';
import { Backup, backUp, chooseFolder, isRunning, listBackups, REASON_TEXT, restore, resultText } from './saves';
import { appName, openFolder, pickFolder } from './steam';

const SHOWN = 8;

const when = (backup: Backup) =>
	new Date(backup.created * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

async function backUpNow(appId: number) {
	notify(appName(appId), 'Backing up saves and settings…');
	notify(appName(appId), resultText(await backUp(appId, 'manual')));
}

async function choose(appId: number) {
	let path: string | undefined;
	try {
		path = await pickFolder(`Choose the save folder for ${appName(appId)}`);
	} catch (error) {
		console.error('[Game Toolkit] Folder picker failed:', error);
		return notify(appName(appId), "Steam couldn't open its folder picker");
	}
	if (!path) return;
	const code = await chooseFolder(appId, path);
	if (code === 'ok') await backUpNow(appId);
	else notify(appName(appId), resultText(code));
}

function askRestore(appId: number, backup: Backup, anchor: HTMLElement) {
	const name = appName(appId);
	openDialog(
		<ConfirmModal
			strTitle={`Restore ${name}?`}
			strDescription={`This replaces your current saves and settings with the ones from ${when(backup)}. Your current ones are backed up first. Settings stored inside the game's install folder are not changed. If Steam Cloud asks which saves to keep the next time you play, choose the ones on this computer.`}
			strOKButtonText="Restore"
			onOK={async () => {
				if (isRunning(appId)) return notify(name, 'Close the game before restoring');
				notify(name, 'Restoring…');
				const code = await restore(appId, backup.id);
				notify(name, code === 'ok' ? `Restored the backup from ${when(backup)}` : `Not restored. ${resultText(code)}`);
			}}
		/>,
		anchor,
		'Restore a backup',
		560,
		380,
	);
}

export function SavesMenu({ appId, anchor }: { appId: number; anchor: HTMLElement }) {
	const [backups, setBackups] = useState<Backup[]>([]);
	const [folder, setFolder] = useState<string>();

	useEffect(() => {
		let open = true;
		listBackups(appId)
			.then((reply) => {
				if (!open) return;
				setBackups(reply.backups);
				setFolder(reply.folder);
			})
			.catch((error) => console.error('[Game Toolkit] Could not list backups:', error));
		return () => {
			open = false;
		};
	}, [appId]);

	return (
		<>
			<MenuItem onClick={() => backUpNow(appId)}>Back up saves and settings</MenuItem>
			{backups.length ? (
				<MenuGroup label="Restore a backup">
					{backups.slice(0, SHOWN).map((backup) => (
						<MenuItem key={backup.id} onClick={() => askRestore(appId, backup, anchor)}>
							{when(backup)}, {REASON_TEXT[backup.reason]}
						</MenuItem>
					))}
					{folder && <MenuSeparator />}
					{folder && <MenuItem onClick={() => openFolder(folder)}>Open backups folder</MenuItem>}
				</MenuGroup>
			) : (
				<MenuItem disabled>No backups to restore yet</MenuItem>
			)}
			<MenuItem onClick={() => choose(appId)}>Choose save folder…</MenuItem>
		</>
	);
}
