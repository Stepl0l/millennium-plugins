import { ErrorBoundary, Navigation } from 'millennium';
import { useEffect, useState } from 'react';
import { lastOpened, pluginPages, remember } from './plugins';
import { setSelected } from './tab';

const STYLE = `
.plugins-tab{display:flex;box-sizing:border-box;width:100%;height:100%;min-height:0;flex:1;color:#c6d4df;font-size:14px;line-height:20px}
.plugins-tab nav{flex:0 0 220px;box-sizing:border-box;padding:24px 12px;overflow-y:auto;display:flex;flex-direction:column;gap:4px;background:#00000033}
.plugins-tab nav button{display:flex;align-items:center;gap:10px;flex:none;width:100%;box-sizing:border-box;padding:9px 12px;border:0;border-radius:6px;background:none;color:#b8bcbf;font:inherit;text-align:left;cursor:pointer}
.plugins-tab nav button:hover{background:#ffffff14;color:#fff}
.plugins-tab nav button[aria-current=page]{background:#ffffff1f;color:#fff;box-shadow:inset 3px 0 0 var(--gd-accent,#1a9fff)}
.plugins-tab nav button:focus-visible{outline:2px solid var(--gd-accent,#1a9fff)}
.plugins-tab nav svg{flex:none;width:16px;height:16px}
.plugins-tab nav .plugins-tab-manage{margin-top:auto;color:#8f98a0;font-size:13px}
.plugins-tab main{flex:1 1 0;min-width:0;overflow-y:auto;padding:24px 32px 48px}
.plugins-tab main>div{max-width:1000px}
.plugins-tab h1{margin:0 0 16px;color:#fff;font-size:24px;line-height:30px;font-weight:600}
@media (max-width:760px){.plugins-tab nav{flex-basis:170px}.plugins-tab main{padding:20px 18px 40px}}`;

export function Page() {
	const [pages, setPages] = useState(pluginPages);
	const [chosen, setChosen] = useState(lastOpened);
	useEffect(() => {
		setSelected(true);
		// Plugins start one by one, so one can still be missing just after Steam opens.
		const timer = setInterval(() => {
			setPages((old) => {
				const now = pluginPages();
				return now.map((page) => page.id).join() === old.map((page) => page.id).join() ? old : now;
			});
		}, 2000);
		return () => {
			clearInterval(timer);
			setSelected(false);
		};
	}, []);

	const current = pages.find((page) => page.id === chosen) ?? pages[0];
	return (
		<div className="plugins-tab">
			<style>{STYLE}</style>
			<nav aria-label="Plugins">
				{pages.map((page) => (
					<button
						key={page.id}
						type="button"
						aria-current={page === current ? 'page' : undefined}
						onClick={() => {
							remember(page.id);
							setChosen(page.id);
						}}
					>
						{page.icon}
						<span>{page.name}</span>
					</button>
				))}
				<button type="button" className="plugins-tab-manage" onClick={() => Navigation.Navigate('/millennium/settings/plugins')}>
					Turn plugins on or off
				</button>
			</nav>
			<main key={current?.id}>
				<div>
					{current ? (
						<>
							<h1>{current.name}</h1>
							<ErrorBoundary>{current.content}</ErrorBoundary>
						</>
					) : (
						'No running plugin has a page to show.'
					)}
				</div>
			</main>
		</div>
	);
}
