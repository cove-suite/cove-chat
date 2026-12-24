import { MOTION } from './values';

export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const running = new WeakMap<Element, Animation>();

/**
 * Plays frames on an element with the Web Animations API. A second call on the same element cuts the first one short,
 * and nothing is kept on the element afterwards. With "reduce motion" only the opacity part is played.
 */
export function animate(el: Element, frames: Keyframe[], ms: number = MOTION.medium, ease: string = MOTION.out, delay = 0): Animation | null {
	if (typeof el.animate !== 'function') return null;
	if (reducedMotion()) {
		if (!frames.some((f) => 'opacity' in f)) return null;
		frames = frames.map(({ opacity, offset }) => ({ opacity, offset }));
		ms = MOTION.fast;
	}
	running.get(el)?.cancel();
	const animation = el.animate(frames, { duration: ms, easing: ease, delay, fill: 'backwards' });
	running.set(el, animation);
	return animation;
}

/**
 * Runs `done` once when the exit frames have played. A timer backs the animation up, because a hidden tab (or a test
 * DOM) may never report the end.
 */
export function afterExit(el: Element, frames: Keyframe[], ms: number, done: () => void): () => void {
	let finished = false;
	const finish = () => {
		if (finished) return;
		finished = true;
		clearTimeout(timer);
		done();
	};
	const animation = animate(el, frames, ms);
	const timer = setTimeout(finish, animation ? ms + 50 : 0);
	animation?.finished.then(finish, () => {});
	return finish;
}
