import { DialogButton } from 'millennium';
import type { CSSProperties, ReactNode } from 'react';

export const muted: CSSProperties = { color: '#8f98a0', fontSize: '12px', lineHeight: '17px' };
export const warning: CSSProperties = { color: '#e5b143', fontSize: '13px', lineHeight: '18px' };
export const good: CSSProperties = { color: '#a3cf06', fontSize: '13px', lineHeight: '18px' };

export function SmallButton(props: { children: ReactNode; disabled?: boolean; onClick: (event: any) => void }) {
	return (
		<DialogButton style={{ width: 'auto', minWidth: 0, flex: 'none', padding: '0 16px' }} disabled={props.disabled} onClick={props.onClick}>
			{props.children}
		</DialogButton>
	);
}
