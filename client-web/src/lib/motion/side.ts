import { animate } from './animate';

const SHIFT = 28;

/** Content of the tab that was picked comes in from that tab's side. */
export function enterFromSide(el: Element, step: number): void {
	const x = SHIFT * Math.sign(step) * (getComputedStyle(el).direction === 'rtl' ? -1 : 1);
	animate(el, [{ opacity: 0, transform: `translateX(${x}px)` }, { opacity: 1, transform: 'none' }]);
}
