import { ConfirmModal, Dropdown, TextField } from 'millennium';
import { useEffect, useRef, useState } from 'react';
import { asReply, chooseProgram, describe, DOWNLOAD_PAGE, loadState, pair, refreshList, setHost, setQuality, State } from './moonlight';
import { openWebsite, pickProgram } from './steam';
import { good, muted, SmallButton, warning } from './ui';

const AUTO = 'Let Moonlight decide';
const RESOLUTIONS = { '1280x720': '720p', '1920x1080': '1080p', '2560x1440': '1440p', '3840x2160': '4K' };
const RATES = [30, 60, 90, 120, 144];
const SPEEDS = [10, 20, 30, 50, 80, 100, 150];

type Quality = Pick<State, 'resolution' | 'fps' | 'bitrate'>;
interface Option {
	data: string | number | null;
	label: string;
}

/** Keeps a saved value that is not one of the usual ones. */
function options(usual: Option[], saved: string | number | undefined, label: (value: any) => string): Option[] {
	const all = [{ data: null, label: AUTO }, ...usual];
	return saved === undefined || all.some((option) => option.data === saved) ? all : [...all, { data: saved, label: label(saved) }];
}

function Choice(props: { label: string; note?: string; options: Option[]; value: string | number | undefined; onPick: (value: any) => void }) {
	return (
		<div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '10px' }}>
			<div style={{ flex: '1 1 0', minWidth: 0 }}>
				<div style={{ color: '#dcdedf' }}>{props.label}</div>
				{props.note && <div style={muted}>{props.note}</div>}
			</div>
			<div style={{ width: '220px', flex: 'none' }}>
				<Dropdown rgOptions={props.options} selectedOption={props.value ?? null} onChange={(option) => props.onPick(option.data ?? undefined)} />
			</div>
		</div>
	);
}

const heading = { color: '#fff', fontSize: '15px', marginTop: '22px' };
const buttons = { display: 'flex', gap: '10px', flexWrap: 'wrap' as const, marginTop: '10px' };

export function Settings() {
	const [state, setState] = useState<State>();
	const [host, setHostText] = useState('');
	const [busy, setBusy] = useState(false);
	const [result, setResult] = useState<{ ok: boolean; text: string }>();
	const [trouble, setTrouble] = useState<string>();
	const open = useRef(true);

	const load = async () => {
		try {
			const loaded = await loadState();
			if (!open.current) return undefined;
			setState(loaded);
			return loaded;
		} catch (error) {
			if (open.current) setTrouble(describe(asReply(error)));
			return undefined;
		}
	};

	useEffect(() => {
		open.current = true;
		load().then((loaded) => loaded && setHostText(loaded.host ?? ''));
		return () => {
			open.current = false;
		};
	}, []);

	if (!state) return <div style={trouble ? warning : muted}>{trouble ?? 'Loading…'}</div>;

	const test = async () => {
		setBusy(true);
		setResult(undefined);
		const saved = await setHost(host);
		const reply = saved.code === 'ok' ? await refreshList() : saved;
		if (!open.current) return;
		const now = await load();
		if (!open.current) return;
		const count = now?.apps.length ?? 0;
		setBusy(false);
		setResult(
			reply.code === 'ok'
				? { ok: true, text: `Connected. ${now?.host} offers ${count} ${count === 1 ? 'entry' : 'entries'}: ${now?.apps.slice(0, 6).join(', ')}${count > 6 ? '…' : ''}` }
				: { ok: false, text: describe(reply, now?.host) },
		);
	};
	const startPairing = async () => {
		const saved = await setHost(host);
		const reply = saved.code === 'ok' ? await pair() : saved;
		if (!open.current) return;
		await load();
		setResult(
			reply.code === 'ok'
				? { ok: true, text: "Moonlight is showing a PIN. In Sunshine's page on the gaming PC, open PIN, type it in, then test the connection here." }
				: { ok: false, text: describe(reply, host) },
		);
	};
	const useProgram = async (path: string) => {
		const reply = await chooseProgram(path);
		setTrouble(reply.code === 'ok' ? undefined : describe(reply));
		await load();
	};
	const browse = async () => {
		try {
			const path = await pickProgram('Choose Moonlight.exe');
			if (path) await useProgram(path);
		} catch (error) {
			console.error('[Moonlight Launcher] File picker:', error);
			setTrouble("Steam couldn't open its file picker.");
		}
	};
	const quality = async (change: Quality) => {
		const { resolution, fps, bitrate } = { ...state, ...change };
		const reply = await setQuality({ resolution, fps, bitrate });
		setTrouble(reply.code === 'ok' ? undefined : describe(reply));
		await load();
	};

	return (
		<div style={{ padding: '4px 0 24px' }}>
			<div style={muted}>
				Plays games from your gaming PC on this one, using Moonlight here and Sunshine there. Steam's own Remote Play needs no setup, so try that first: sign in to
				Steam on both PCs, then use the arrow beside Play or Install.
			</div>
			{trouble && <div style={{ ...warning, marginTop: '10px' }}>{trouble}</div>}

			<div style={heading}>Moonlight on this PC</div>
			<div style={state.program ? muted : warning}>
				{state.program ?? (state.chosen ? `Not found any more: ${state.chosen}` : "Moonlight wasn't found. Install it, or choose Moonlight.exe if you keep it somewhere unusual.")}
			</div>
			<div style={buttons}>
				<SmallButton onClick={browse}>Choose Moonlight.exe</SmallButton>
				<SmallButton onClick={() => useProgram('')}>{state.chosen ? 'Use the usual place' : 'Look again'}</SmallButton>
				{!state.program && <SmallButton onClick={() => openWebsite(DOWNLOAD_PAGE)}>Open Moonlight's website</SmallButton>}
			</div>

			<div style={heading}>Gaming PC</div>
			<TextField label="Computer name or address" spellCheck={false} value={host} onChange={(event) => setHostText(event.target.value)} />
			<div style={muted}>For example GAMING-PC or 192.168.1.20. Add a port only if you changed Sunshine's.</div>
			<div style={buttons}>
				<SmallButton disabled={busy || !host.trim()} onClick={test}>
					{busy ? 'Looking for it…' : 'Save and test connection'}
				</SmallButton>
				<SmallButton disabled={busy || !host.trim() || !state.program} onClick={startPairing}>
					Pair
				</SmallButton>
			</div>
			{busy && <div style={{ ...muted, marginTop: '8px' }}>This can take up to a minute if the gaming PC is asleep.</div>}
			{result && <div style={{ ...(result.ok ? good : warning), marginTop: '8px' }}>{result.text}</div>}

			<div style={heading}>Picture</div>
			<Choice
				label="Resolution"
				options={options(
					Object.entries(RESOLUTIONS).map(([data, label]) => ({ data, label })),
					state.resolution,
					(value) => value,
				)}
				value={state.resolution}
				onPick={(resolution) => quality({ resolution })}
			/>
			<Choice
				label="Frame rate"
				options={options(
					RATES.map((data) => ({ data, label: `${data} frames per second` })),
					state.fps,
					(value) => `${value} frames per second`,
				)}
				value={state.fps}
				onPick={(fps) => quality({ fps })}
			/>
			<Choice
				label="Bitrate"
				note="Higher looks better but needs a faster network."
				options={options(
					SPEEDS.map((speed) => ({ data: speed * 1000, label: `${speed} Mbps` })),
					state.bitrate,
					(value) => `${value / 1000} Mbps`,
				)}
				value={state.bitrate}
				onPick={(bitrate) => quality({ bitrate })}
			/>
		</div>
	);
}

/** The same settings, opened from a game's page. `closeModal` is supplied by Steam. */
export function SettingsDialog({ closeModal }: { closeModal?: () => void }) {
	return (
		<ConfirmModal strTitle="Moonlight Launcher" strOKButtonText="Done" bAlertDialog onOK={closeModal} onCancel={closeModal} closeModal={closeModal}>
			<Settings />
		</ConfirmModal>
	);
}
