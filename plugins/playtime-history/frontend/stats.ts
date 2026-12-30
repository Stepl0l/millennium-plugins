// Turns records into what the page shows. Days, weeks and months follow the computer's calendar.
import type { PlayRecord } from './recorder';
import { addDays, dayStart, localText } from './time';

export type Unit = 'day' | 'week' | 'month';

export interface Bucket {
	start: number;
	end: number;
	/** Seconds for each app. */
	apps: Map<number, number>;
	total: number;
	unseen: number;
}

export interface GameTotal {
	app: number;
	game: string;
	seconds: number;
}

/** The part of a record's time that falls between two moments. */
export function secondsWithin(r: PlayRecord, from: number, to: number): number {
	const length = r.end - r.start;
	if (length <= 0) return r.start >= from && r.start < to ? r.seconds : 0;
	return (r.seconds * Math.max(0, Math.min(r.end, to) - Math.max(r.start, from))) / length;
}

export function unitStart(ms: number, unit: Unit, firstDay = 1): number {
	const d = new Date(ms);
	if (unit === 'month') return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
	return unit === 'week' ? addDays(ms, -((d.getDay() - firstDay + 7) % 7)) : dayStart(ms);
}

export function nextUnit(ms: number, unit: Unit): number {
	const d = new Date(ms);
	return unit === 'month' ? new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime() : addDays(ms, unit === 'week' ? 7 : 1);
}

/** One bucket for each day, week or month touching the range, including empty ones. */
export function buckets(records: PlayRecord[], from: number, to: number, unit: Unit, firstDay = 1): Bucket[] {
	const list: Bucket[] = [];
	for (let at = unitStart(from, unit, firstDay); at < to; at = nextUnit(at, unit))
		list.push({ start: Math.max(at, from), end: Math.min(nextUnit(at, unit), to), apps: new Map(), total: 0, unseen: 0 });
	for (const r of records) {
		if (r.end < from || r.start >= to) continue;
		for (const b of list) {
			const seconds = secondsWithin(r, b.start, b.end);
			if (!seconds) continue;
			b.apps.set(r.app, (b.apps.get(r.app) ?? 0) + seconds);
			b.total += seconds;
			if (r.kind === 'unseen') b.unseen += seconds;
		}
	}
	return list;
}

/** Games by time played, most first. */
export function gameTotals(records: PlayRecord[], from: number, to: number): GameTotal[] {
	const totals = new Map<number, GameTotal>();
	for (const r of records) {
		const seconds = secondsWithin(r, from, to);
		if (!seconds) continue;
		const total = totals.get(r.app) ?? { app: r.app, game: r.game, seconds: 0 };
		total.seconds += seconds;
		total.game = r.game;
		totals.set(r.app, total);
	}
	return [...totals.values()].sort((a, b) => b.seconds - a.seconds || a.app - b.app);
}

/** Calendar days in the range that were recorded, counting the first and today. */
export function recordedDays(from: number, to: number, since: number, now: number): number {
	let days = 0;
	for (let at = dayStart(Math.max(from, since)); at < Math.min(to, now + 1); at = addDays(at, 1)) days++;
	return days;
}

/** Gives each game a colour slot it keeps while it stays on the page, whatever its rank. */
export class Slots {
	private slots = new Map<number, number>();
	constructor(private size: number) {}
	assign(apps: number[]): Map<number, number> {
		const visible = apps.slice(0, this.size);
		const taken = new Set<number>();
		const waiting: number[] = [];
		for (const app of visible) {
			const slot = this.slots.get(app);
			if (slot === undefined || taken.has(slot)) waiting.push(app);
			else taken.add(slot);
		}
		for (const app of waiting) {
			let slot = 0;
			while (taken.has(slot)) slot++;
			taken.add(slot);
			this.slots.set(app, slot);
		}
		return new Map(visible.map((app) => [app, this.slots.get(app)!]));
	}
}

/** Up to four round steps, in seconds, that reach the tallest bar. */
export function axisTicks(most: number): number[] {
	const minutes = Math.max(most / 60, 1);
	const steps = [1, 2, 5, 10, 15, 30, 60, 120, 180, 240, 360, 600, 1200, 1800, 3000, 6000, 12000, 30000, 60000];
	const step = steps.find((s) => minutes / s <= 4) ?? Math.ceil(minutes / 240) * 60;
	return Array.from({ length: Math.ceil(minutes / step) + 1 }, (_, i) => i * step * 60);
}

/** "2 h 5 min", "45 min" or "under 1 min". */
export function duration(seconds: number): string {
	if (seconds <= 0) return '0 min';
	const minutes = Math.round(seconds / 60);
	if (minutes < 1) return 'under 1 min';
	const hours = Math.floor(minutes / 60);
	if (!hours) return `${minutes} min`;
	return minutes % 60 && hours < 100 ? `${hours.toLocaleString()} h ${minutes % 60} min` : `${Math.round(minutes / 60).toLocaleString()} h`;
}

const cell = (value: string) => {
	// A name starting like a formula would be run by spreadsheet programs.
	const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
	return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function toCsv(records: PlayRecord[]): string {
	const rows = records.map((r) => [
		r.game,
		String(r.app),
		localText(r.start, ' '),
		localText(r.end, ' '),
		(r.seconds / 3600).toFixed(2),
		r.kind === 'played' ? 'Recorded while playing' : 'Not seen live (from Steam totals)',
	]);
	const head = ['Game', 'Steam app ID', 'Start', 'End', 'Hours', 'How it was counted'];
	return '\ufeff' + [head, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
