import { DialogButton } from 'millennium';
import { useEffect, useRef, useState } from 'react';
import { displayName, formatBytes, Item, Kind, measure, openFolder, remove, startScan } from './scan';
import { ShaderCaches } from './ShaderCaches';
import { button, dangerButton, muted } from './styles';
import { RESTART_TEXT, useNeedsRestart } from './version';

const SECTIONS: { kind: Kind; title: string; note: string }[] = [
	{ kind: 'game', title: 'Game folders', note: 'May still hold saves, mods or games you added yourself. Look inside before removing anything.' },
	{ kind: 'workshop', title: 'Workshop files', note: 'Mods and maps for games that are no longer installed.' },
	{ kind: 'download', title: 'Unfinished downloads', note: 'Partial downloads for games that are no longer installed.' },
	{ kind: 'shader', title: 'Shader caches of uninstalled games', note: 'Steam rebuilds these if you reinstall the game.' },
];

function details(item: Item): string {
	if (item.linked) return 'Link to a folder somewhere else, not measured';
	if (item.error) return `Could not be measured: ${item.error}`;
	const parts = [`Changed ${new Date(item.modified * 1000).toLocaleDateString()}`];
	if (item.files !== undefined) parts.push(`${item.files.toLocaleString()} ${item.files === 1 ? 'file' : 'files'}`);
	if (item.skipped) parts.push(`${item.skipped} folders not counted`);
	return parts.join(' · ');
}

function Row({ item, locked, onRemove }: { item: Item; locked: boolean; onRemove: (item: Item) => Promise<string | undefined> }) {
	const [step, setStep] = useState<'idle' | 'confirm' | 'moving'>('idle');
	const [message, setMessage] = useState<string>();
	const size = item.linked || item.error ? '–' : item.bytes === undefined ? '…' : formatBytes(item.bytes) + (item.done ? '' : '…');

	const ask = () => {
		setMessage(undefined);
		setStep('confirm');
	};
	const move = async () => {
		setStep('moving');
		setMessage(await onRemove(item));
		setStep('idle');
	};

	return (
		<div style={{ padding: '8px 0', borderTop: '1px solid #ffffff14' }}>
			<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px', opacity: item.removed ? 0.5 : 1 }}>
				<div style={{ flex: '1 1 150px', minWidth: 0 }}>
					<div title={item.folder} style={{ color: '#dcdedf', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
						{displayName(item)}
					</div>
					<div style={muted}>{item.removed ? 'Moved to the Recycle Bin' : details(item)}</div>
				</div>
				<div style={{ color: '#dcdedf', whiteSpace: 'nowrap' }}>{size}</div>
				{!item.removed && (
					<DialogButton style={button} onClick={() => openFolder(item.folder)}>
						Open
					</DialogButton>
				)}
				{!item.removed && item.done && (
					<DialogButton style={button} disabled={locked || step !== 'idle'} onClick={ask}>
						Remove
					</DialogButton>
				)}
			</div>
			{step !== 'idle' && (
				<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px', marginTop: '8px', padding: '10px 12px', background: '#00000040' }}>
					<div style={{ flex: '1 1 150px', minWidth: 0, color: '#dcdedf', fontSize: '13px' }}>
						{step === 'moving' ? 'Moving to the Recycle Bin…' : `Move ${size} to the Recycle Bin?`}
					</div>
					<DialogButton style={button} disabled={step === 'moving'} onClick={() => setStep('idle')}>
						Cancel
					</DialogButton>
					<DialogButton style={dangerButton} disabled={locked || step === 'moving'} onClick={move}>
						Move
					</DialogButton>
				</div>
			)}
			{message && <div style={{ color: '#e5b143', fontSize: '13px', marginTop: '6px' }}>{message}</div>}
		</div>
	);
}

export function Page() {
	const outdated = useNeedsRestart();
	const [items, setItems] = useState<Item[]>();
	const [problems, setProblems] = useState<string[]>([]);
	const [scanning, setScanning] = useState(false);
	const [removing, setRemoving] = useState(false);
	const scanNumber = useRef(0);
	const run = useRef(0);

	// Stop measuring when the page closes.
	useEffect(() => () => void run.current++, []);

	const scan = async () => {
		const current = ++run.current;
		const update = (id: number, change: Partial<Item>) =>
			setItems((list) => list?.map((item) => (item.id === id ? { ...item, ...change } : item)));
		setScanning(true);
		setItems(undefined);
		setProblems([]);
		try {
			const found = await startScan();
			if (run.current !== current) return;
			scanNumber.current = found.scan;
			setItems(found.items);
			setProblems(found.problems);
			for (const item of found.items) {
				if (item.linked) continue;
				try {
					let progress: Partial<Item>;
					do {
						progress = await measure(found.scan, item.id);
						if (run.current !== current) return;
						update(item.id, progress);
					} while (!progress.done);
				} catch (error) {
					update(item.id, { error: String((error as Error)?.message ?? error) });
				}
			}
		} catch (error) {
			if (run.current === current) setProblems([`The scan failed: ${(error as Error)?.message ?? error}`]);
		}
		if (run.current === current) setScanning(false);
	};

	const removeItem = async (item: Item) => {
		setRemoving(true);
		try {
			const problem = await remove(scanNumber.current, item.id);
			if (!problem) setItems((list) => list?.map((other) => (other.id === item.id ? { ...other, removed: true } : other)));
			return problem;
		} catch (error) {
			return `Something went wrong: ${(error as Error)?.message ?? error}. Scan again to see what is there.`;
		} finally {
			setRemoving(false);
		}
	};

	const remaining = items?.filter((item) => !item.removed) ?? [];
	const anyRemoved = remaining.length < (items?.length ?? 0);
	const removedBytes = (items ?? []).reduce((total, item) => total + (item.removed ? item.bytes ?? 0 : 0), 0);
	const sum = (list: Item[]) => list.reduce((total, item) => total + (item.error || item.removed ? 0 : item.bytes ?? 0), 0);
	const summary = !items
		? scanning
			? 'Looking for leftovers…'
			: 'Find files left behind by games you have uninstalled.'
		: remaining.length
			? `${formatBytes(sum(items))} in ${remaining.length} ${remaining.length === 1 ? 'leftover' : 'leftovers'}${scanning ? ', still measuring…' : ''}`
			: problems.length
				? 'No leftovers found in the folders that could be checked.'
				: anyRemoved
					? 'No leftovers left.'
					: 'No leftovers found.';

	if (outdated) return <div style={{ padding: '4px 0 24px', color: '#e5b143', fontSize: '14px' }}>{RESTART_TEXT}</div>;

	return (
		<div style={{ padding: '4px 0 24px' }}>
			<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px' }}>
				<div style={{ flex: '1 1 150px', minWidth: 0 }}>
					<div style={{ color: '#fff', fontSize: '16px' }}>{summary}</div>
					<div style={muted}>
						{anyRemoved
							? `Moved ${formatBytes(removedBytes)} to the Recycle Bin. Empty it to free the space.`
							: 'Removed folders go to the Recycle Bin, so you can restore them.'}
					</div>
				</div>
				<DialogButton style={{ width: 'auto', minWidth: '96px', flex: 'none' }} disabled={scanning || removing} onClick={scan}>
					{scanning ? 'Scanning…' : items ? 'Scan again' : 'Scan'}
				</DialogButton>
			</div>
			{problems.map((problem) => (
				<div key={problem} style={{ color: '#e5b143', fontSize: '13px', marginTop: '12px' }}>
					{problem}
				</div>
			))}
			{SECTIONS.map(({ kind, title, note }) => {
				const list = (items ?? []).filter((item) => item.kind === kind).sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0));
				if (!list.length) return null;
				return (
					<div key={kind} style={{ marginTop: '24px' }}>
						<div style={{ display: 'flex', justifyContent: 'space-between', color: '#66c0f4', fontSize: '14px' }}>
							<span>{title}</span>
							<span>{formatBytes(sum(list))}</span>
						</div>
						<div style={{ ...muted, margin: '2px 0 8px' }}>{note}</div>
						{list.map((item) => (
							<Row key={`${scanNumber.current}-${item.id}`} item={item} locked={scanning || removing} onRemove={removeItem} />
						))}
					</div>
				);
			})}
			<ShaderCaches disabled={scanning || removing} />
		</div>
	);
}
