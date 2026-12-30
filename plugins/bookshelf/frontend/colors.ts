/** Box colours, taken from each cover and remembered so the shelf looks right at once next time. */
const KEY = 'bookshelf.colors';
const AT_ONCE = 6;

export interface BoxColor {
	css: string;
	hue: number;
}

export function toHsl(r: number, g: number, b: number): [number, number, number] {
	const max = Math.max(r, g, b) / 255;
	const min = Math.min(r, g, b) / 255;
	const l = (max + min) / 2;
	const d = max - min;
	if (!d) return [0, 0, l];
	const s = d / (1 - Math.abs(2 * l - 1));
	const [x, y, z] = [r / 255, g / 255, b / 255];
	const h = max === x ? ((y - z) / d + 6) % 6 : max === y ? (z - x) / d + 2 : (x - y) / d + 4;
	return [h * 60, s, l];
}

/** Picks a strong, common colour, kept dark enough for white text. */
export function pickColor(pixels: ArrayLike<number>): BoxColor {
	const buckets = new Map<number, number[]>();
	for (let i = 0; i < pixels.length; i += 4) {
		const key = ((pixels[i] >> 5) << 6) | ((pixels[i + 1] >> 5) << 3) | (pixels[i + 2] >> 5);
		const sum = buckets.get(key) ?? [0, 0, 0, 0];
		sum[0] += pixels[i];
		sum[1] += pixels[i + 1];
		sum[2] += pixels[i + 2];
		sum[3]++;
		buckets.set(key, sum);
	}
	let best = 0;
	let color: [number, number, number] = [210, 0.15, 0.25];
	for (const [r, g, b, n] of buckets.values()) {
		const hsl = toHsl(r / n, g / n, b / n);
		const score = n * (0.15 + hsl[1]) * (1 - Math.abs(hsl[2] - 0.4));
		if (score > best) [best, color] = [score, hsl];
	}
	const [h, s, l] = color;
	return {
		css: `hsl(${Math.round(h)} ${Math.round(Math.min(s, 0.7) * 100)}% ${Math.round(Math.min(Math.max(l, 0.16), 0.36) * 100)}%)`,
		// Greys sort after the colours.
		hue: s < 0.12 ? 400 + l : h,
	};
}

/** Used until a cover has been read, and for games without one. */
export function plainColor(id: number): BoxColor {
	const hue = (id * 47) % 360;
	return { css: `hsl(${hue} 18% 26%)`, hue: 500 + hue / 360 };
}

export class Colors {
	private known: Record<string, [string, number]> = {};
	private queue: { id: number; covers: string[]; done: (color: BoxColor) => void }[] = [];
	private asked = new Set<number>();
	private busy = 0;
	private stopped = false;
	private saveTimer?: ReturnType<typeof setTimeout>;

	constructor(private doc: Document) {
		try {
			const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
			for (const [id, value] of Object.entries<any>(saved ?? {}))
				if (Array.isArray(value) && /^hsl\([\d .%]+\)$/.test(value[0]) && Number.isFinite(value[1])) this.known[id] = [value[0], value[1]];
		} catch {
			// Damaged: read the covers again.
		}
	}

	get(id: number): BoxColor | undefined {
		const found = this.known[id];
		return found && { css: found[0], hue: found[1] };
	}

	/** Reads a cover's colour once. `done` is called only if there is one. */
	request(id: number, covers: string[], done: (color: BoxColor) => void): void {
		if (this.known[id] || this.asked.has(id) || !covers.length) return;
		this.asked.add(id);
		this.queue.push({ id, covers, done });
		this.next();
	}

	get waiting(): number {
		return this.queue.length + this.busy;
	}

	stop(): void {
		this.stopped = true;
		this.queue = [];
		if (this.saveTimer !== undefined) {
			clearTimeout(this.saveTimer);
			this.save();
		}
	}

	private next(): void {
		while (!this.stopped && this.busy < AT_ONCE && this.queue.length) {
			const job = this.queue.shift()!;
			this.busy++;
			loadCover(this.doc, job.covers, (img) => {
				this.busy--;
				if (this.stopped) return;
				const color = img && this.read(img);
				if (color) {
					this.known[job.id] = [color.css, color.hue];
					job.done(color);
					this.saveTimer ??= setTimeout(() => this.save(), 2000);
				}
				this.next();
			});
		}
	}

	private read(img: HTMLImageElement): BoxColor | null {
		try {
			const canvas = this.doc.createElement('canvas');
			canvas.width = 24;
			canvas.height = 36;
			const context = canvas.getContext('2d', { willReadFrequently: true })!;
			context.drawImage(img, 0, 0, 24, 36);
			return pickColor(context.getImageData(0, 0, 24, 36).data);
		} catch {
			// Pictures from another address can't be read; the plain colour stays.
			return null;
		}
	}

	private save(): void {
		this.saveTimer = undefined;
		try {
			localStorage.setItem(KEY, JSON.stringify(this.known));
		} catch {
			// Full storage only means reading the covers again.
		}
	}
}

/** Tries each address in turn; gives null when none works. */
export function loadCover(doc: Document, covers: string[], done: (img: HTMLImageElement | null) => void, index = 0): void {
	if (index >= covers.length) return done(null);
	const img = doc.createElement('img');
	img.onload = () => done(img);
	img.onerror = () => loadCover(doc, covers, done, index + 1);
	img.src = covers[index];
}
