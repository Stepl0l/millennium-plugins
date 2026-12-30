import { KeyboardEvent, useEffect, useRef, useState } from 'react';
import { axisTicks, Bucket, duration, Unit } from './stats';

export interface Series {
	key: string;
	label: string;
	color: string;
	seconds(bucket: Bucket): number;
}

const HEIGHT = 240;
const TOP = 10;
const BOTTOM = 24;
const LEFT = 46;
const GAP = 2;
const MAX_BAR = 24;
const LABEL_WIDTH = 54;
const TIP_WIDTH = 230;

const text = (ms: number, options: Intl.DateTimeFormatOptions) => new Date(ms).toLocaleDateString(undefined, options);

export function periodName(b: Bucket, unit: Unit): string {
	if (unit === 'month') return text(b.start, { month: 'long', year: 'numeric' });
	const full: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' };
	if (unit === 'day') return text(b.start, full);
	return `${text(b.start, { day: 'numeric', month: 'short' })} to ${text(b.end - 1, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

const axisLabel = (seconds: number) => (seconds % 3600 && seconds < 36000 ? `${Math.round(seconds / 60)} min` : `${(seconds / 3600).toLocaleString()} h`);

/** A column with rounded top corners, square at the bottom. */
function topBar(x: number, y: number, width: number, height: number): string {
	const r = Math.min(4, width / 2, height);
	return `M${x} ${y + height}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + width - r}Q${x + width} ${y} ${x + width} ${y + r}V${y + height}Z`;
}

export function Chart({ buckets, series, unit }: { buckets: Bucket[]; series: Series[]; unit: Unit }) {
	const frame = useRef<HTMLDivElement>(null);
	const [width, setWidth] = useState(600);
	const [active, setActive] = useState<number>();
	const [tabStop, setTabStop] = useState(buckets.length - 1);

	useEffect(() => {
		const el = frame.current;
		const view = el?.ownerDocument.defaultView as (Window & typeof globalThis) | null | undefined;
		if (!el || !view) return;
		const measure = () => el.clientWidth && setWidth(Math.max(280, el.clientWidth));
		measure();
		const observer = new view.ResizeObserver(measure);
		observer.observe(el);
		return () => observer.disconnect();
	}, []);

	const ticks = axisTicks(Math.max(0, ...buckets.map((b) => b.total)));
	const most = ticks[ticks.length - 1];
	const plot = HEIGHT - TOP - BOTTOM;
	const y = (seconds: number) => TOP + plot * (1 - seconds / most);
	const slot = (width - LEFT) / buckets.length;
	const bar = Math.min(MAX_BAR, Math.max(1, slot - GAP));
	const every = Math.ceil(LABEL_WIDTH / slot);
	const stop = Math.min(tabStop, buckets.length - 1);
	const shown = active === undefined ? undefined : buckets[active];

	const onKeyDown = (event: KeyboardEvent<SVGElement>) => {
		const last = buckets.length - 1;
		const to = { ArrowLeft: stop - 1, ArrowRight: stop + 1, Home: 0, End: last }[event.key];
		if (event.key === 'Escape' && shown) {
			event.stopPropagation();
			return setActive(undefined);
		}
		if (to === undefined) return;
		event.preventDefault();
		event.stopPropagation();
		const next = Math.max(0, Math.min(last, to));
		setTabStop(next);
		frame.current?.querySelector<SVGElement>(`[data-bar="${next}"]`)?.focus();
	};

	const column = (b: Bucket, i: number) => {
		const x = LEFT + slot * i + (slot - bar) / 2;
		const parts = series.map((s) => ({ s, seconds: s.seconds(b) })).filter((p) => p.seconds > 0);
		let base = 0;
		return parts.map(({ s, seconds }, n) => {
			const bottom = y(base) - (n ? GAP : 0);
			base += seconds;
			const height = Math.max(1, bottom - y(base));
			const shape = n === parts.length - 1 ? topBar(x, bottom - height, bar, height) : `M${x} ${bottom}h${bar}v${-height}h${-bar}Z`;
			return <path key={s.key} d={shape} fill={s.color} />;
		});
	};

	const tipLeft = shown ? LEFT + slot * (active! + 0.5) : 0;
	return (
		<div ref={frame} style={{ position: 'relative' }} onMouseLeave={() => setActive(undefined)}>
			<svg width={width} height={HEIGHT} role="group" aria-label="Playtime chart. Use the left and right arrow keys to move between bars." onKeyDown={onKeyDown} style={{ display: 'block', maxWidth: '100%' }}>
				{ticks.map((tick) => (
					<g key={tick}>
						<line x1={LEFT} x2={width} y1={y(tick)} y2={y(tick)} stroke={tick ? '#2c333d' : '#4a5361'} strokeWidth="1" />
						<text x={LEFT - 8} y={y(tick) + 4} textAnchor="end" fontSize="11" fill="#9aa3ad" style={{ fontVariantNumeric: 'tabular-nums' }}>
							{axisLabel(tick)}
						</text>
					</g>
				))}
				{buckets.map((b, i) => (
					<g key={b.start}>
						<g style={{ filter: active === i ? 'brightness(1.2)' : undefined }}>{column(b, i)}</g>
						{(buckets.length - 1 - i) % every === 0 && slot * (i + 0.5) > 16 && (
							<text x={Math.min(LEFT + slot * (i + 0.5), width - 20)} y={HEIGHT - 7} textAnchor="middle" fontSize="11" fill="#9aa3ad">
								{text(b.start, unit === 'month' ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' })}
							</text>
						)}
						<rect
							className="pth-bar"
							data-bar={i}
							x={LEFT + slot * i}
							y={TOP}
							width={slot}
							height={plot}
							fill="transparent"
							role="img"
							tabIndex={i === stop ? 0 : -1}
							aria-label={`${periodName(b, unit)}: ${duration(b.total)}. ${series
								.filter((s) => s.seconds(b) > 0)
								.map((s) => `${s.label} ${duration(s.seconds(b))}`)
								.join(', ')}`}
							onMouseEnter={() => setActive(i)}
							onFocus={() => {
								setActive(i);
								setTabStop(i);
							}}
							onBlur={() => setActive(undefined)}
						/>
					</g>
				))}
			</svg>
			{shown && (
				<div className="pth-tip" style={{ width: TIP_WIDTH, left: tipLeft + TIP_WIDTH + 14 > width ? Math.max(0, tipLeft - TIP_WIDTH - 14) : tipLeft + 14 }}>
					<div style={{ color: '#9aa3ad' }}>{periodName(shown, unit)}</div>
					<div style={{ color: '#fff', fontSize: '15px', fontWeight: 600, margin: '1px 0 4px' }}>{shown.total ? duration(shown.total) : 'No play recorded'}</div>
					{[...series]
						.reverse()
						.filter((s) => s.seconds(shown) > 0)
						.map((s) => (
							<div key={s.key} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
								<span style={{ width: '10px', height: '3px', borderRadius: '2px', background: s.color, flex: 'none' }} />
								<span style={{ color: '#fff', flex: 'none' }}>{duration(s.seconds(shown))}</span>
								<span className="pth-cut" style={{ color: '#b8bfc7' }}>
									{s.label}
								</span>
							</div>
						))}
					{shown.unseen >= 60 && <div style={{ color: '#9aa3ad', marginTop: '4px' }}>{duration(shown.unseen)} not seen live</div>}
				</div>
			)}
		</div>
	);
}
