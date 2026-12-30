import { MenuGroup, MenuItem, MenuSeparator } from 'millennium';
import { useEffect, useState } from 'react';
import { findActive, loadProfiles, Outcome, Profile, switchTo } from './profiles';
import { OptionsEditor } from './OptionsEditor';
import { ProfileEditor } from './ProfileEditor';
import { openDialog } from './dialog';
import { notify } from './message';
import { isRunning } from './saves';
import { appName, readLaunchOptions } from './steam';

const FAILED: Record<Exclude<Outcome, 'ok'>, string> = {
	unread: "Nothing changed: Steam didn't share this game's current launch options.",
	unsaved: "Nothing changed: your current launch options couldn't be saved first.",
	unconfirmed: "Steam didn't confirm the change. Check the game's Properties.",
};

async function use(appId: number, label: string, options: string) {
	const { outcome, kept } = await switchTo(appId, options).catch(() => ({ outcome: 'unconfirmed' as const, kept: undefined }));
	if (outcome !== 'ok') return notify(appName(appId), FAILED[outcome]);
	const parts = [`Launch options: ${label}.`];
	if (kept) parts.push(`Your previous options are saved as "${kept}".`);
	if (isRunning(appId)) parts.push('This applies the next time you start the game.');
	notify(appName(appId), parts.join(' '));
}

export function LaunchMenu({ appId, anchor }: { appId: number; anchor: HTMLElement }) {
	const [profiles, setProfiles] = useState<Profile[]>();
	const [current, setCurrent] = useState<string>();
	const [failed, setFailed] = useState(false);

	useEffect(() => {
		let open = true;
		Promise.all([loadProfiles(appId), readLaunchOptions(appId)]).then(
			([list, options]) => {
				if (!open) return;
				setProfiles(list);
				setCurrent(options);
				setFailed(options === undefined);
			},
			() => open && setFailed(true),
		);
		return () => {
			open = false;
		};
	}, [appId]);

	const ready = profiles !== undefined && current !== undefined;
	const active = ready ? findActive(profiles, current) : undefined;
	const none = ready && !active && !current.trim();
	const mark = (on: boolean, text: string) => (on ? `✓ ${text}` : text);

	return (
		<MenuGroup label="Launch options">
			{failed && <MenuItem disabled>Couldn't load launch options</MenuItem>}
			{!failed && !ready && <MenuItem disabled>Loading…</MenuItem>}
			{ready && <MenuItem onClick={() => use(appId, 'none', '')}>{mark(none, 'None')}</MenuItem>}
			{ready && !active && !none && <MenuItem disabled>✓ Current options (not in a profile)</MenuItem>}
			{ready &&
				profiles.map((profile) => (
					<MenuItem key={profile.name} onClick={() => use(appId, profile.name, profile.options)}>
						{mark(profile === active, profile.name)}
					</MenuItem>
				))}
			{ready && <MenuSeparator />}
			{ready && (
				<MenuItem onClick={() => openDialog(<OptionsEditor appId={appId} current={current} />, anchor, 'Common launch options', 640, 640)}>
					Common options…
				</MenuItem>
			)}
			{ready && (
				<MenuItem onClick={() => openDialog(<ProfileEditor appId={appId} profiles={profiles} current={current} />, anchor, 'Launch profiles', 760, 520)}>
					{profiles.length ? 'Edit profiles…' : 'Add a profile…'}
				</MenuItem>
			)}
		</MenuGroup>
	);
}
