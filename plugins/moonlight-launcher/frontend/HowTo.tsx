import { ConfirmModal } from 'millennium';
import { useRef, useState } from 'react';
import { appName } from './steam';
import { muted, SmallButton, warning } from './ui';

/** Copies the way Steam's own text boxes do. False if Steam refused. */
function copy(input: HTMLInputElement): boolean {
	input.focus();
	input.select();
	return input.ownerDocument.execCommand('copy');
}

export function CopyRow({ label, text }: { label: string; text: string }) {
	const input = useRef<HTMLInputElement>(null);
	const [copied, setCopied] = useState<boolean>();
	return (
		<div style={{ margin: '6px 0 10px' }}>
			<div style={muted}>{label}</div>
			<div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
				<input
					ref={input}
					readOnly
					value={text}
					style={{ flex: '1 1 0', minWidth: 0, height: '32px', padding: '0 10px', background: '#23262e', color: '#fff', border: 0, borderRadius: '2px' }}
				/>
				<SmallButton onClick={() => input.current && setCopied(copy(input.current))}>{copied ? 'Copied' : 'Copy'}</SmallButton>
			</div>
			{copied === false && <div style={warning}>Steam didn't allow copying. Select the text and press Ctrl+C.</div>}
		</div>
	);
}

const step = { margin: '0 0 8px' };

/** Follows "Steam game, URI" in Sunshine's app examples. `closeModal` is supplied by Steam. */
export function HowTo({ appId, closeModal }: { appId: number; closeModal?: () => void }) {
	// Quote marks cannot be started from here, so suggest a name without them.
	const name = appName(appId).replace(/"/g, '').trim();
	return (
		<ConfirmModal strTitle={`Add ${name || 'this game'} to Sunshine`} strOKButtonText="Done" bAlertDialog onOK={closeModal} onCancel={closeModal} closeModal={closeModal}>
			<div style={{ color: '#dcdedf', fontSize: '14px', lineHeight: '20px' }}>
				<div style={{ ...muted, marginBottom: '12px' }}>
					Do this once per game, on the gaming PC. The game must be installed there. You can also open Sunshine's page from this PC and paste these in.
				</div>
				<div style={step}>1. Open Sunshine's page in a browser on the gaming PC: https://localhost:47990</div>
				<div style={step}>2. Go to Applications and choose Add New.</div>
				<div style={step}>3. Fill in the name:</div>
				<CopyRow label="Application Name" text={name} />
				<div style={step}>4. Leave Command empty. Under Detached Commands, choose Add Detached Command and enter:</div>
				<CopyRow label="Detached Command" text={`steam://rungameid/${appId}`} />
				<div style={step}>5. Save. Back here, choose Refresh the list in the Moonlight menu.</div>
			</div>
		</ConfirmModal>
	);
}
