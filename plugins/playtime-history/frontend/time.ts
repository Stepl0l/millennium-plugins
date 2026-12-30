export const DAY_MS = 86_400_000;

const two = (n: number) => String(n).padStart(2, '0');

/** Local date and time as the clock on the wall shows it. */
export function localText(ms: number, separator = 'T'): string {
	const d = new Date(ms);
	return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}${separator}${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}

/** Readable local time that still names one exact moment, e.g. 2026-12-29T18:05:00+01:00. */
export function isoLocal(ms: number): string {
	const offset = -new Date(ms).getTimezoneOffset();
	const size = Math.abs(offset);
	return `${localText(ms)}${offset < 0 ? '-' : '+'}${two(Math.floor(size / 60))}:${two(size % 60)}`;
}

export function dayStart(ms: number): number {
	const d = new Date(ms);
	return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Moves by calendar days, so days with a daylight saving change stay whole. */
export function addDays(ms: number, days: number): number {
	const d = new Date(ms);
	return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime();
}
