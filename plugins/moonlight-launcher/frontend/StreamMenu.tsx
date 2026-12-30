import { Menu, MenuItem, MenuSeparator } from 'millennium';
import { useEffect, useState } from 'react';
import { Chooser } from './Chooser';
import { openDialog } from './dialog';
import { HowTo } from './HowTo';
import { fallbacks } from './match';
import { notify } from './message';
import { asReply, describe, loadState, refreshList, State, stream, targetFor } from './moonlight';
import { appName } from './steam';
import { SettingsDialog } from './Settings';

async function refresh(host: string, appId: number) {
	notify('Moonlight', `Asking ${host} for its games. This can take up to a minute…`);
	const reply = await refreshList();
	if (reply.code !== 'ok') return notify("Couldn't get the list", describe(reply, host));
	const state = await loadState().catch(() => undefined);
	const target = state && targetFor(state, appId);
	notify('List refreshed', target ? `"${target}" is ready to stream.` : `${host} doesn't list ${appName(appId)} yet.`);
}

export function StreamMenu({ appId, anchor }: { appId: number; anchor: HTMLElement }) {
	const [state, setState] = useState<State>();
	const [trouble, setTrouble] = useState<string>();

	useEffect(() => {
		let open = true;
		loadState().then(
			(loaded) => open && setState(loaded),
			(error) => open && setTrouble(describe(asReply(error))),
		);
		return () => {
			open = false;
		};
	}, []);

	if (!state) {
		return (
			<Menu label="Moonlight">
				<MenuItem disabled>{trouble ?? 'Loading…'}</MenuItem>
			</Menu>
		);
	}

	const { host, program, apps } = state;
	const ready = !!host && !!program;
	const target = ready ? targetFor(state, appId) : undefined;
	const others = ready ? fallbacks(apps).filter((app) => app !== target) : [];

	return (
		<Menu label="Moonlight">
			{!program && <MenuItem disabled>Moonlight wasn't found on this PC</MenuItem>}
			{program && !host && <MenuItem disabled>Your gaming PC isn't set yet</MenuItem>}
			{target && <MenuItem onClick={() => stream(target, host)}>{`Stream ${target}`}</MenuItem>}
			{ready && !target && <MenuItem disabled>{apps.length ? `This game isn't in the list from ${host}` : `No list from ${host} yet`}</MenuItem>}
			{others.map((app) => (
				<MenuItem key={app} onClick={() => stream(app, host)}>
					{`Stream ${app} instead`}
				</MenuItem>
			))}
			{ready && <MenuSeparator />}
			{ready && apps.length > 0 && (
				<MenuItem onClick={() => openDialog(<Chooser appId={appId} state={state} />, anchor, 'Choose what to stream', 640, 560)}>Choose what starts for this game…</MenuItem>
			)}
			{ready && <MenuItem onClick={() => refresh(host, appId)}>{apps.length ? 'Refresh the list' : 'Get the list of games'}</MenuItem>}
			<MenuItem onClick={() => openDialog(<HowTo appId={appId} />, anchor, 'Add a game to Sunshine', 640, 560)}>How to add this game…</MenuItem>
			<MenuItem onClick={() => openDialog(<SettingsDialog />, anchor, 'Moonlight Launcher', 720, 680)}>{ready ? 'Settings…' : 'Set up Moonlight…'}</MenuItem>
		</Menu>
	);
}
