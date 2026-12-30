import { ConfirmModal, DialogButton } from 'millennium';
import { useState } from 'react';
import { countText, Missed, POST_LIMIT } from './missed';
import { Post, postLink } from './news';
import { appName, openSteamLink } from './steam';

const muted = { color: '#8f98a0', fontSize: '12px', lineHeight: '17px' };
const date = (time: number) => new Date(time * 1000).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

/** `closeModal` is supplied by Steam. */
export function UpdatesDialog({ appId, missed, closeModal }: { appId: number; missed: Missed; closeModal?: () => void }) {
	const [problem, setProblem] = useState('');
	const { updates, others, since, more } = missed;

	const open = (post: Post) => {
		let opened = false;
		try {
			opened = openSteamLink(postLink(appId, post));
		} catch (error) {
			console.error('[What Changed] Could not open a post:', String(error));
		}
		setProblem(opened ? '' : "Steam couldn't open your web browser. Try again.");
	};

	const list = (posts: Post[]) =>
		posts.map((post) => (
			<div key={post.id} style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '10px 0', borderTop: '1px solid #ffffff14' }}>
				<div style={{ flex: '1 1 0', minWidth: 0, overflowWrap: 'anywhere' }}>
					<div style={{ color: '#fff', fontSize: '15px', lineHeight: '20px' }}>{post.title}</div>
					<div style={muted}>{date(post.date)}</div>
					{post.excerpt && <div style={{ color: '#c6cbd0', fontSize: '13px', lineHeight: '18px', marginTop: '4px' }}>{post.excerpt}</div>}
				</div>
				<DialogButton
					style={{ width: 'auto', minWidth: 0, flex: 'none', padding: '0 14px' }}
					title="Opens in your web browser"
					aria-label={`Open ${post.title}`}
					onClick={() => open(post)}
				>
					Open post
				</DialogButton>
			</div>
		));

	return (
		<ConfirmModal
			strTitle={`What changed in ${appName(appId)}`}
			strOKButtonText="Close"
			bAlertDialog
			onOK={closeModal}
			onCancel={closeModal}
			closeModal={closeModal}
		>
			<div style={{ color: '#dcdedf', fontSize: '14px', marginBottom: '12px' }}>
				{countText(missed)} since you last played on {date(since)}
			</div>
			{more && <div style={{ ...muted, marginBottom: '12px' }}>There are more. Only the game's newest {POST_LIMIT} posts are checked.</div>}
			{problem && (
				<div role="alert" style={{ color: '#e5b143', fontSize: '13px', marginBottom: '12px' }}>
					{problem}
				</div>
			)}
			<div style={{ maxHeight: '55vh', overflowY: 'auto', paddingRight: '8px' }}>
				{list(updates)}
				{updates.length > 0 && others.length > 0 && <div style={{ color: '#8f98a0', fontSize: '13px', margin: '18px 0 8px' }}>Other news from the developer</div>}
				{list(others)}
			</div>
		</ConfirmModal>
	);
}
