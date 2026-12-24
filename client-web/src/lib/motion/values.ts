/** The app's motion values. The Tailwind plugin (tailwind.motion.js) and the animation helpers both read these. */
export const MOTION = {
	quick: 120,
	fast: 180,
	medium: 260,
	slow: 350,
	out: 'cubic-bezier(.22,1,.36,1)',
	pop: 'cubic-bezier(.34,1.36,.64,1)',
} as const;
