import type { Visit } from './missed';
import { accountId } from './steam';

// Small values kept in Steam's own page storage on this computer.
const PREFIX = 'whats-changed.';
export const DAY = 86400;
export const DEFAULT_DAYS = 7;

function read(name: string): string | null {
	try {
		return localStorage.getItem(PREFIX + name);
	} catch {
		return null;
	}
}

function write(name: string, value: string): void {
	try {
		localStorage.setItem(PREFIX + name, value);
	} catch (error) {
		console.error('[What Changed] Could not save:', String(error));
	}
}

export const enabled = {
	get: () => read('enabled') !== 'off',
	set: (on: boolean) => write('enabled', on ? 'on' : 'off'),
};

export const minimumDays = {
	get(): number {
		const text = read('minimum-days');
		return text !== null && /^\d{1,4}$/.test(text) ? Number(text) : DEFAULT_DAYS;
	},
	set: (days: number) => write('minimum-days', String(days)),
};

export const minimumAway = () => minimumDays.get() * DAY;

const visitName = (appId: number) => `visit.${accountId()}.${appId}`;

export function readVisit(appId: number): Visit {
	const visit: Visit = {};
	try {
		const saved = JSON.parse(read(visitName(appId)) ?? '{}');
		for (const key of ['since', 'until', 'seen'] as const) {
			if (Number.isInteger(saved?.[key]) && saved[key] > 0) visit[key] = saved[key];
		}
	} catch {
		// Damaged: start again with nothing remembered.
	}
	return visit;
}

export const writeVisit = (appId: number, visit: Visit) => write(visitName(appId), JSON.stringify(visit));
