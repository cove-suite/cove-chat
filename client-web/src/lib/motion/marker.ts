import { afterExit, reducedMotion } from './animate';

const SLIDE_MS = 250;
const sliding = new WeakMap<Element, { ghost: HTMLElement; finish: () => void }>();

/**
 * Slides the selection mark of a tab row or rail from the tab that lost it to the one that got it. A stand-in does the
 * moving (the underline or the raised fill, whichever the tab uses) and is removed when it arrives.
 */
export function slideMarker(group: HTMLElement, from: HTMLElement, to: HTMLElement): void {
	if (reducedMotion() || typeof group.animate !== 'function') return;
	const running = sliding.get(group);
	const start = (running?.ghost ?? from).getBoundingClientRect();
	running?.finish();

	const transition = to.style.transition;
	to.style.transition = 'none';
	const look = getComputedStyle(to);
	const underline = parseFloat(look.borderBottomWidth) > 0 && look.backgroundColor === 'rgba(0, 0, 0, 0)';
	const end = to.getBoundingClientRect();
	const box = group.getBoundingClientRect();
	if (!end.width || !start.width) {
		to.style.transition = transition;
		return;
	}

	const height = underline ? parseFloat(look.borderBottomWidth) : end.height;
	const top = underline ? end.bottom - height : end.top;
	const ghost = document.createElement('div');
	ghost.setAttribute('aria-hidden', 'true');
	ghost.dataset.motionMarker = '';
	Object.assign(ghost.style, {
		position: 'absolute',
		pointerEvents: 'none',
		zIndex: '-1',
		left: `${end.left - box.left + group.scrollLeft - group.clientLeft}px`,
		top: `${top - box.top + group.scrollTop - group.clientTop}px`,
		width: `${end.width}px`,
		height: `${height}px`,
		margin: '0',
		transformOrigin: '0 0',
		borderRadius: underline ? '0' : look.borderRadius,
		background: underline ? look.borderBottomColor : look.backgroundColor,
		boxShadow: underline ? '' : look.boxShadow,
	});
	const was = { background: to.style.background, borderBottomColor: to.style.borderBottomColor, boxShadow: to.style.boxShadow };
	if (underline) to.style.borderBottomColor = 'transparent';
	else Object.assign(to.style, { background: 'transparent', boxShadow: 'none' });
	// The stand-in sits behind the tabs' text but above the group's own background.
	if (getComputedStyle(group).position === 'static') group.style.position = 'relative';
	group.style.isolation = 'isolate';
	group.append(ghost);

	const dx = start.left - end.left;
	const dy = underline ? start.bottom - end.bottom : start.top - end.top;
	const scaleY = underline ? 1 : start.height / end.height;
	const finish = afterExit(
		ghost,
		[{ transform: `translate(${dx}px, ${dy}px) scale(${start.width / end.width}, ${scaleY})` }, { transform: 'none' }],
		SLIDE_MS,
		() => {
			ghost.remove();
			sliding.delete(group);
			Object.assign(to.style, was);
			// Restore the transition only after the colours are back, so they do not fade in again.
			void to.offsetWidth;
			to.style.transition = transition;
		},
	);
	sliding.set(group, { ghost, finish });
}
