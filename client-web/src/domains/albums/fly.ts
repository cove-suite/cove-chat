import { animate, reducedMotion } from '@/lib/motion/animate';

/** Where a tile of the send window was, until its place in the chat has been drawn. */
const flights = new Map<string, { rect: DOMRect; node: HTMLElement }>();
const FLIGHT_MS = 380;
const WAIT_MS = 1500;

/** Called just before the send window closes, with one of its tiles. */
export function takeOff(id: string, el: HTMLElement): void {
	if (reducedMotion()) return;
	const rect = el.getBoundingClientRect();
	const node = el.cloneNode(true) as HTMLElement;
	node.querySelectorAll('button').forEach((b) => b.remove());
	flights.set(id, { rect, node });
	setTimeout(() => flights.delete(id), WAIT_MS);
}

/** Moves a copy of the window's tile to `target`, which stays hidden until the copy arrives. */
export function land(id: string, target: HTMLElement): void {
	const flight = flights.get(id);
	if (!flight) return;
	flights.delete(id);
	const to = target.getBoundingClientRect();
	const { rect, node } = flight;
	if (!to.width || !rect.width) return;
	Object.assign(node.style, {
		position: 'fixed',
		left: `${to.left}px`,
		top: `${to.top}px`,
		width: `${to.width}px`,
		height: `${to.height}px`,
		margin: '0',
		zIndex: '120',
		pointerEvents: 'none',
		transformOrigin: '0 0',
	});
	node.setAttribute('aria-hidden', 'true');
	document.body.appendChild(node);
	target.style.opacity = '0';
	const done = () => {
		clearTimeout(timer);
		node.remove();
		target.style.opacity = '';
	};
	const timer = setTimeout(done, FLIGHT_MS + 80);
	const animation = animate(
		node,
		[{ transform: `translate(${rect.left - to.left}px, ${rect.top - to.top}px) scale(${rect.width / to.width}, ${rect.height / to.height})` }, { transform: 'none' }],
		FLIGHT_MS,
	);
	animation?.finished.then(done, () => {});
}

/** Where files were last let go, for the tiles of the send window to come from. */
let dropped: { x: number; y: number; at: number } | null = null;

export function noteDrop(x: number, y: number): void {
	dropped = { x, y, at: Date.now() };
}

/** A tile that just appeared in the send window flies in from where the files were let go. */
export function fromDrop(el: HTMLElement, index: number): void {
	if (!dropped || Date.now() - dropped.at > 1200) return;
	const box = el.getBoundingClientRect();
	if (!box.width) return;
	const dx = dropped.x - (box.left + box.width / 2);
	const dy = dropped.y - (box.top + box.height / 2);
	animate(
		el,
		[{ transform: `translate(${dx}px, ${dy}px) scale(${Math.min(1, 96 / box.width)}) rotate(${index % 2 ? 8 : -8}deg)` }, { transform: 'none' }],
		420,
		undefined,
		Math.min(index, 9) * 35,
	);
}
