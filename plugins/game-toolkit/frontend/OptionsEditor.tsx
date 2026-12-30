import { ConfirmModal } from 'millennium';
import { useEffect, useState } from 'react';
import { type Engine, ENGINES, isOn, toggle } from './launchOptions';
import { notify } from './message';
import { isRunning } from './saves';
import { appName, writeLaunchOptions } from './steam';

const muted = { color: '#8f98a0', fontSize: '12px', lineHeight: '17px' };

/** Checkboxes for well known launch options. `closeModal` is supplied by Steam. */
export function OptionsEditor({ appId, current, closeModal }: { appId: number; current: string; closeModal?: () => void }) {
	const [engine, setEngine] = useState<Engine>();
	const [options, setOptions] = useState(current);

	useEffect(() => {
		let open = true;
		backend
			.get_engine(appId)
			.catch(() => '')
			.then((found: string) => open && setEngine(found in ENGINES ? (found as Engine) : ''));
		return () => {
			open = false;
		};
	}, [appId]);

	const save = async () => {
		if (options.trim() === current.trim()) return;
		if (options.length > 1000) return notify(appName(appId), 'Nothing changed: the launch options are too long.');
		const saved = await writeLaunchOptions(appId, options.trim()).catch(() => false);
		if (!saved) return notify(appName(appId), "Steam didn't confirm the change. Check the game's Properties.");
		notify(appName(appId), isRunning(appId) ? 'Launch options saved. They apply the next time you start the game.' : 'Launch options saved');
	};

	const info = engine === undefined ? undefined : ENGINES[engine];
	return (
		<ConfirmModal
			strTitle={`${appName(appId)} launch options`}
			strOKButtonText="Save"
			bOKDisabled={options.trim() === current.trim()}
			onOK={save}
			onCancel={closeModal}
			closeModal={closeModal}
		>
			{!info && <div style={muted}>Looking at the game's files…</div>}
			{info && (
				<div>
					{info.name && <div style={{ ...muted, marginBottom: '6px' }}>Made with {info.name}, so these options are for that engine. A game can still ignore some of them.</div>}
					{info.note && <div style={{ ...muted, marginBottom: '6px' }}>{info.note}</div>}
					{info.choices.map((choice) => (
						<label key={choice.text} style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '7px 0', cursor: 'pointer' }}>
							<input
								type="checkbox"
								checked={isOn(options, choice, info.choices)}
								onChange={() => setOptions((text) => toggle(text, choice, info.choices))}
								style={{ width: '18px', height: '18px', margin: '1px 0 0', flex: 'none', accentColor: 'var(--gd-accent, #1a9fff)' }}
							/>
							<span style={{ minWidth: 0 }}>
								<span style={{ display: 'block', color: '#fff', fontSize: '14px' }}>
									{choice.name} <code style={{ color: '#8f98a0', fontSize: '12px' }}>{choice.text}</code>
								</span>
								<span style={{ ...muted, display: 'block' }}>{choice.about}</span>
							</span>
						</label>
					))}
				</div>
			)}
			<div style={{ marginTop: '10px', padding: '8px 10px', background: '#00000040', borderRadius: '4px', overflowWrap: 'anywhere', fontSize: '13px', color: '#dcdedf' }}>
				{options.trim() || 'No launch options'}
			</div>
		</ConfirmModal>
	);
}
