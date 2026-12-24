/**
 * The moving dust over hidden text. Fine particles in the text's own colour drift and twinkle inside each line of the
 * covered text; on reveal they scatter away from the tapped point while the words fade in, nearest first.
 *
 * The text is made of `[data-w]` elements (words) that are invisible while covered. They are only given inline styles
 * here, never moved, so the framework that rendered them stays in charge.
 */

interface Line { x: number; y: number; w: number; h: number }
interface Dot { line: Line; x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; tone: number }

/** One particle per this many square pixels, up to MAX_DOTS for one message part. */
const AREA_PER_DOT = 3;
const MAX_DOTS = 5000;
/** Room around the text for particles that fly off, so none is cut at the edge. */
const PAD = 24;
const FRAME_MS = 1000 / 40;
/** Pixels a second at which the reveal spreads from the tapped point. */
const SPREAD = 700;
const SPREAD_MAX_MS = 420;
const SCATTER_MS = 520;
const WORD_MS = 260;
const TONES = [0.35, 0.65, 1];

const covers = new Set<Cover>();
let raf = 0;
let last = 0;

function tick(now: number): void {
	raf = requestAnimationFrame(tick);
	if (now - last < FRAME_MS - 2) return;
	const dt = Math.min(now - last, 60) / 1000;
	last = now;
	for (const cover of covers) if (cover.visible) cover.draw(dt, now);
}

function schedule(): void {
	const wanted = [...covers].some((c) => c.visible && (!c.still || c.origin));
	if (wanted && !raf) {
		last = performance.now();
		raf = requestAnimationFrame(tick);
	} else if (!wanted && raf) {
		cancelAnimationFrame(raf);
		raf = 0;
	}
}

const between = (a: number, b: number) => a + Math.random() * (b - a);

class Cover {
	visible = true;
	/** Reduced motion: the dust is drawn once and does not move. */
	still = matchMedia('(prefers-reduced-motion: reduce)').matches;
	origin: { x: number; y: number; at: number } | null = null;
	private canvas = document.createElement('canvas');
	private ctx = this.canvas.getContext('2d');
	private dots: Dot[] = [];
	private box = { w: 0, h: 0 };
	private color = '';
	private seen: IntersectionObserver;
	private resized: ResizeObserver;

	private root: HTMLElement;

	constructor(root: HTMLElement) {
		this.root = root;
		this.canvas.setAttribute('aria-hidden', 'true');
		this.canvas.style.cssText = 'position:absolute;left:0;top:0;width:100px;height:100px;pointer-events:none;max-width:none';
		if (getComputedStyle(root).position === 'static') root.style.position = 'relative';
		root.append(this.canvas);
		this.measure();
		this.seen = new IntersectionObserver(([entry]) => {
			this.visible = entry.isIntersecting;
			schedule();
		});
		this.seen.observe(this.canvas);
		// The width of the block around the text decides where the lines break.
		this.resized = new ResizeObserver(() => !this.origin && this.measure());
		// Inline elements never report a size.
		let block = root.parentElement ?? root;
		while (block.parentElement && getComputedStyle(block).display === 'inline') block = block.parentElement;
		this.resized.observe(block);
		covers.add(this);
		schedule();
	}

	private measure(): void {
		const { canvas, root, ctx } = this;
		// Sizes as laid out, relative to the canvas: a message that is still growing into place measures smaller on screen.
		const now = canvas.getBoundingClientRect();
		const scale = now.width / parseFloat(canvas.style.width) || 1;
		const words = [...root.querySelectorAll('[data-w]')]
			.flatMap((el) => [...el.getClientRects()])
			.filter((r) => r.width > 0)
			.map((r) => new DOMRect((r.x - now.x) / scale, (r.y - now.y) / scale, r.width / scale, r.height / scale));
		if (!words.length || !ctx) return;
		// Words of one line become one strip, so the dust has no gaps at the spaces.
		const lines: DOMRect[] = [];
		for (const r of words) {
			const line = lines.find((l) => Math.abs(l.top + l.height / 2 - r.top - r.height / 2) < Math.max(l.height, r.height) / 2);
			if (!line) lines.push(new DOMRect(r.x, r.y, r.width, r.height));
			else {
				const right = Math.max(line.right, r.right);
				const bottom = Math.max(line.bottom, r.bottom);
				line.x = Math.min(line.x, r.x);
				line.y = Math.min(line.y, r.y);
				line.width = right - line.x;
				line.height = bottom - line.y;
			}
		}
		const left = Math.min(...lines.map((l) => l.left)) - PAD;
		const top = Math.min(...lines.map((l) => l.top)) - PAD;
		const w = Math.ceil(Math.max(...lines.map((l) => l.right)) + PAD - left);
		const h = Math.ceil(Math.max(...lines.map((l) => l.bottom)) + PAD - top);
		canvas.style.left = `${parseFloat(canvas.style.left) + left}px`;
		canvas.style.top = `${parseFloat(canvas.style.top) + top}px`;
		const dpr = Math.min(devicePixelRatio || 1, 2);
		canvas.width = w * dpr;
		canvas.height = h * dpr;
		canvas.style.width = `${w}px`;
		canvas.style.height = `${h}px`;
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		this.box = { w, h };
		this.color = getComputedStyle(root).color;

		// Line boxes are taller than the letters: keep the dust to the letters' height.
		const strips = lines.map((l) => ({ x: l.x - left, y: l.y - top + l.height * 0.1, w: l.width, h: l.height * 0.8 }));
		const area = strips.reduce((sum, s) => sum + s.w * s.h, 0);
		const count = Math.min(MAX_DOTS, Math.ceil(area / AREA_PER_DOT));
		this.dots = strips.flatMap((line) =>
			Array.from({ length: Math.ceil((count * line.w * line.h) / area) }, () => this.spawn({ line } as Dot, Math.random())),
		);
		this.draw(0, performance.now());
	}

	private spawn(dot: Dot, progress = 0): Dot {
		const { line } = dot;
		const angle = between(0, Math.PI * 2);
		const speed = between(3, 11);
		dot.x = line.x + Math.random() * line.w;
		dot.y = line.y + Math.random() * line.h;
		dot.vx = Math.cos(angle) * speed;
		dot.vy = Math.sin(angle) * speed;
		dot.life = between(0.7, 2);
		dot.age = progress * dot.life;
		dot.size = between(0.7, 1.4);
		dot.tone = Math.floor(Math.random() * TONES.length);
		return dot;
	}

	draw(dt: number, now: number): void {
		const { ctx, box, origin } = this;
		if (!ctx) return;
		ctx.clearRect(0, 0, box.w, box.h);
		ctx.fillStyle = this.color;
		// Particles of similar strength are drawn together: a few fills instead of thousands.
		const LEVELS = 6;
		const levels: Path2D[] = Array.from({ length: LEVELS }, () => new Path2D());
		let left = 0;
		for (const dot of this.dots) {
			let gone = 0;
			if (origin) {
				const dx = dot.x - origin.x;
				const dy = dot.y - origin.y;
				const far = Math.hypot(dx, dy) || 1;
				const since = now - origin.at - Math.min((far / SPREAD) * 1000, SPREAD_MAX_MS);
				if (since > 0) {
					gone = Math.min(since / SCATTER_MS, 1);
					const push = 95 * (1 - gone) ** 2 * dt;
					dot.x += (dx / far) * push + dot.vx * 3 * dt;
					dot.y += (dy / far) * push + dot.vy * 3 * dt;
				}
				if (gone >= 1) continue;
			} else {
				dot.age += dt;
				if (dot.age >= dot.life) this.spawn(dot);
				dot.x += dot.vx * dt;
				dot.y += dot.vy * dt;
				// Turn back at the edge, so the dust never lies over the words next to it.
				const { x, y, w, h } = dot.line;
				if (dot.x < x || dot.x > x + w - dot.size) dot.vx = Math.abs(dot.vx) * (dot.x < x ? 1 : -1);
				if (dot.y < y || dot.y > y + h - dot.size) dot.vy = Math.abs(dot.vy) * (dot.y < y ? 1 : -1);
			}
			left++;
			const wave = this.still && !origin ? 0.8 : Math.sin((Math.PI * dot.age) / dot.life);
			const alpha = TONES[dot.tone] * wave * (1 - gone);
			if (alpha < 0.04) continue;
			levels[Math.min(LEVELS - 1, Math.floor(alpha * LEVELS))].rect(dot.x, dot.y, dot.size, dot.size);
		}
		levels.forEach((path, i) => {
			ctx.globalAlpha = (i + 1) / LEVELS;
			ctx.fill(path);
		});
		if (origin && !left) this.stop();
	}

	/** Uncovers the text from a point in window coordinates. */
	reveal(clientX: number, clientY: number): void {
		if (this.origin) return;
		this.resized.disconnect();
		for (const word of this.root.querySelectorAll<HTMLElement>('[data-w]')) {
			const r = word.getBoundingClientRect();
			const far = Math.hypot(r.x + r.width / 2 - clientX, r.y + r.height / 2 - clientY);
			const delay = this.still ? 0 : Math.min((far / SPREAD) * 1000, SPREAD_MAX_MS);
			word.style.transition = `opacity ${WORD_MS}ms ease-out ${Math.round(delay)}ms`;
			word.style.opacity = '1';
		}
		if (this.still) {
			this.stop();
			return;
		}
		// The page may have scrolled since the last measure.
		const at = this.canvas.getBoundingClientRect();
		const scale = at.width / this.box.w || 1;
		this.origin = { x: (clientX - at.left) / scale, y: (clientY - at.top) / scale, at: performance.now() };
		schedule();
	}

	stop(): void {
		if (!covers.delete(this)) return;
		this.seen.disconnect();
		this.resized.disconnect();
		this.canvas.remove();
		schedule();
	}
}

/** Covers the `[data-w]` words inside `root`. Call `stop` when the element goes away. */
export function coverSpoiler(root: HTMLElement): { reveal(x: number, y: number): void; stop(): void } {
	return new Cover(root);
}
