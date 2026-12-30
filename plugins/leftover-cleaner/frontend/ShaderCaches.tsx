import { DialogButton } from 'millennium';
import { useEffect, useRef, useState } from 'react';
import { displayName, formatBytes, openFolder } from './scan';
import { clearShaderCache, describeClear, measureShaderCache, ShaderCache, startShaderScan } from './shaders';
import { button, dangerButton, muted, warning } from './styles';

const WARNING = 'Games rebuild these by themselves, but may stutter or load slower the first time you play them afterwards.';
const message = (error: unknown) => String((error as Error)?.message ?? error);
const canClear = (item: ShaderCache) => !!item.done && !item.linked && !item.error && !!item.bytes;

function details(item: ShaderCache): string {
	if (item.linked) return 'Link to a folder somewhere else, not measured';
	if (item.error) return `Could not be measured: ${item.error}`;
	const parts = [item.library ?? 'Shared by all games and some other programs'];
	if (item.files !== undefined) parts.push(`${item.files.toLocaleString()} ${item.files === 1 ? 'file' : 'files'}`);
	if (item.skipped) parts.push(`${item.skipped} folders not counted`);
	return parts.join(' · ');
}

function Confirm({ text, onCancel, onClear }: { text: string; onCancel: () => void; onClear: () => void }) {
	return (
		<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px', margin: '8px 0', padding: '10px 12px', background: '#00000040' }}>
			<div style={{ flex: '1 1 150px', minWidth: 0, color: '#dcdedf', fontSize: '13px', lineHeight: '18px' }}>
				{text} {WARNING}
			</div>
			<DialogButton style={button} onClick={onCancel}>
				Cancel
			</DialogButton>
			<DialogButton style={dangerButton} onClick={onClear}>
				Clear
			</DialogButton>
		</div>
	);
}

export function ShaderCaches({ disabled }: { disabled: boolean }) {
	const [items, setItems] = useState<ShaderCache[]>();
	const [problems, setProblems] = useState<string[]>([]);
	const [busy, setBusy] = useState<'checking' | 'clearing'>();
	const [asking, setAsking] = useState<number | 'all'>();
	const scanNumber = useRef(0);
	const run = useRef(0);

	// Stop when the page closes. A folder already being moved is finished first.
	useEffect(() => () => void run.current++, []);

	const update = (id: number, change: Partial<ShaderCache>) =>
		setItems((list) => list?.map((item) => (item.id === id ? { ...item, ...change } : item)));

	const measure = async (id: number, current: number) => {
		try {
			let progress: Partial<ShaderCache>;
			do {
				progress = await measureShaderCache(scanNumber.current, id);
				if (run.current !== current) return;
				update(id, progress);
			} while (!progress.done);
		} catch (error) {
			if (run.current === current) update(id, { error: message(error) });
		}
	};

	const check = async () => {
		const current = ++run.current;
		setBusy('checking');
		setAsking(undefined);
		setItems(undefined);
		setProblems([]);
		try {
			const found = await startShaderScan();
			if (run.current !== current) return;
			scanNumber.current = found.scan;
			setItems(found.items);
			setProblems(found.problems);
			for (const item of found.items) {
				if (!item.linked) await measure(item.id, current);
				if (run.current !== current) return;
			}
		} catch (error) {
			if (run.current === current) setProblems([`The check failed: ${message(error)}`]);
		}
		if (run.current === current) setBusy(undefined);
	};

	const clear = async (list: ShaderCache[]) => {
		const current = ++run.current;
		setAsking(undefined);
		setBusy('clearing');
		for (const item of list) {
			update(item.id, { result: 'Moving to the Recycle Bin…' });
			try {
				const reply = await clearShaderCache(scanNumber.current, item.id);
				if (run.current !== current) return;
				update(item.id, { result: describeClear(reply), clearedBytes: (item.clearedBytes ?? 0) + (reply.code === 'ok' || reply.code === 'stopped' ? reply.bytes ?? 0 : 0) });
				if (item.kind === 'game' && reply.code === 'ok') update(item.id, { bytes: 0, files: 0 });
				else await measure(item.id, current);
			} catch (error) {
				if (run.current === current) update(item.id, { result: `Something went wrong: ${message(error)}. Check again to see what is there.` });
			}
			if (run.current !== current) return;
		}
		setBusy(undefined);
	};

	const all = [...(items ?? [])].sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0));
	const total = all.reduce((sum, item) => sum + (item.bytes ?? 0), 0);
	const cleared = all.reduce((sum, item) => sum + (item.clearedBytes ?? 0), 0);
	const clearable = all.filter(canClear);
	const locked = disabled || busy !== undefined;
	const empty = all.filter((item) => item.done && !item.bytes && !item.result && !item.error).length;

	const summary = !items
		? busy
			? 'Looking for shader caches…'
			: 'See how much space shader caches take.'
		: `${formatBytes(total)} in shader caches${busy === 'checking' ? ', still measuring…' : ''}`;

	const groups = [
		{ kind: 'game', title: 'Steam caches of installed games', note: 'Kept by Steam for each game.' },
		{ kind: 'driver', title: 'Graphics driver caches', note: 'Made by your graphics driver and Windows, not by Steam. Files that are in use are left alone.' },
	];

	return (
		<div style={{ marginTop: '36px', paddingTop: '20px', borderTop: '1px solid #ffffff29' }}>
			<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px' }}>
				<div style={{ flex: '1 1 150px', minWidth: 0 }}>
					<div style={{ color: '#fff', fontSize: '16px' }}>{summary}</div>
					<div style={muted}>
						{cleared ? `Moved ${formatBytes(cleared)} to the Recycle Bin. Empty it to free the space.` : 'Games prepare graphics ahead of time and keep the result here, so they run smoothly.'}
					</div>
				</div>
				{clearable.length > 0 && (
					<DialogButton style={button} disabled={locked} onClick={() => setAsking('all')}>
						Clear all
					</DialogButton>
				)}
				<DialogButton style={{ ...button, minWidth: '96px' }} disabled={locked} onClick={check}>
					{busy === 'checking' ? 'Checking…' : busy === 'clearing' ? 'Clearing…' : items ? 'Check again' : 'Check'}
				</DialogButton>
			</div>
			{asking === 'all' && !locked && (
				<Confirm
					text={`Move ${clearable.length === 1 ? 'this cache' : `all ${clearable.length} caches`} (${formatBytes(total)}) to the Recycle Bin?`}
					onCancel={() => setAsking(undefined)}
					onClear={() => clear(clearable)}
				/>
			)}
			{problems.map((problem) => (
				<div key={problem} style={{ ...warning, marginTop: '12px' }}>
					{problem}
				</div>
			))}
			{groups.map(({ kind, title, note }) => {
				const list = all.filter((item) => item.kind === kind && (!item.done || item.bytes || item.result || item.error));
				if (!list.length) return null;
				return (
					<div key={kind} style={{ marginTop: '24px' }}>
						<div style={{ display: 'flex', justifyContent: 'space-between', color: '#66c0f4', fontSize: '14px' }}>
							<span>{title}</span>
							<span>{formatBytes(list.reduce((sum, item) => sum + (item.bytes ?? 0), 0))}</span>
						</div>
						<div style={{ ...muted, margin: '2px 0 8px' }}>{note}</div>
						{list.map((item) => (
							<div key={item.id} style={{ padding: '8px 0', borderTop: '1px solid #ffffff14' }}>
								<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px' }}>
									<div style={{ flex: '1 1 150px', minWidth: 0 }}>
										<div title={item.folder} style={{ color: '#dcdedf', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
											{displayName(item)}
										</div>
										<div style={muted}>{details(item)}</div>
									</div>
									<div style={{ color: '#dcdedf', whiteSpace: 'nowrap' }}>
										{item.linked || item.error ? '–' : item.bytes === undefined ? '…' : formatBytes(item.bytes) + (item.done ? '' : '…')}
									</div>
									{(item.linked || !!item.bytes) && (
										<DialogButton style={button} onClick={() => openFolder(item.folder)}>
											Open
										</DialogButton>
									)}
									{canClear(item) && (
										<DialogButton style={button} disabled={locked} onClick={() => setAsking(item.id)}>
											Clear
										</DialogButton>
									)}
								</div>
								{asking === item.id && !locked && (
									<Confirm text={`Move ${formatBytes(item.bytes ?? 0)} to the Recycle Bin?`} onCancel={() => setAsking(undefined)} onClear={() => clear([item])} />
								)}
								{item.result && <div style={{ ...warning, marginTop: '6px' }}>{item.result}</div>}
							</div>
						))}
					</div>
				);
			})}
			{items && !busy && empty > 0 && (
				<div style={{ ...muted, marginTop: '12px' }}>
					{empty} {empty === 1 ? 'cache is' : 'caches are'} empty and not shown.
				</div>
			)}
		</div>
	);
}
