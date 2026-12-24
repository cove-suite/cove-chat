// The app's motion, in one place. Defines the enter and exit classes that the shared components (and our own) use
// (animate-in, fade-in-0, zoom-in-95, slide-in-from-*, ...) with our timings, plus the few global rules.
import plugin from 'tailwindcss/plugin'
import { MOTION } from './src/lib/motion/values'

const REDUCE = '@media (prefers-reduced-motion: reduce)'
const CALM = '@media (prefers-reduced-motion: no-preference)'
const ms = (n) => `${n}ms`

// The element's own transform is the other end of each keyframe, so centring classes keep working.
const moved = (kind) =>
	`translate(var(--tw-translate-x, 0), var(--tw-translate-y, 0)) translate3d(var(--${kind}-x, 0px), var(--${kind}-y, 0px), 0) scale(var(--${kind}-s, 1))`
const reset = (kind) => ({ [`--${kind}-o`]: 'initial', [`--${kind}-x`]: 'initial', [`--${kind}-y`]: 'initial', [`--${kind}-s`]: 'initial' })

const fade = { DEFAULT: '0', 0: '0', 80: '.8' }
const zoom = { DEFAULT: '.5', 50: '.5', 90: '.9', 95: '.95' }
const slide = { DEFAULT: '100%', 1: '0.25rem', 2: '0.5rem', 4: '1rem', '1/2': '50%' }
const sides = { top: ['y', -1], bottom: ['y', 1], left: ['x', -1], right: ['x', 1] }

function slideUtilities(kind, value, axis, sign) {
	// The kit's dialog names these for its own centring, which needs no help here: it gets the dialog's small rise.
	if (value === '48%') {
		return kind === 'enter'
			? { '--enter-y': '8px', '--enter-s': '.94', animationDuration: `${ms(MOTION.medium)} !important` }
			: { '--exit-s': '.97', animationDuration: '150ms !important' }
	}
	if (value === '50%') return {}
	const rules = { [`--${kind}-${axis}`]: sign < 0 ? `calc(${value} * -1)` : value }
	if (value !== '100%') return rules
	// A sheet: the whole panel from its edge. It sits on the start or end side, so right-to-left mirrors it.
	return {
		...rules,
		animationDuration: `${ms(kind === 'enter' ? MOTION.medium : MOTION.fast)} !important`,
		...(axis === 'x' ? { '&:where([dir="rtl"] *)': { [`--${kind}-x`]: sign < 0 ? value : `calc(${value} * -1)` } } : {}),
	}
}

export default plugin(({ addBase, addUtilities, matchUtilities }) => {
	addBase({
		'@keyframes motion-in': { from: { opacity: 'var(--enter-o, 1)', transform: moved('enter') } },
		'@keyframes motion-out': { to: { opacity: 'var(--exit-o, 1)', transform: moved('exit') } },
		'@keyframes motion-fade-in': { from: { opacity: 'var(--enter-o, 1)' } },
		'@keyframes motion-fade-out': { to: { opacity: 'var(--exit-o, 1)' } },

		// Menus, popovers, selects: grow out of their button, without sliding.
		'[data-radix-popper-content-wrapper] > [data-state]': {
			'--enter-s': '.92 !important',
			'--exit-s': '.99 !important',
			'--enter-x': '0px !important',
			'--enter-y': '0px !important',
			animationDuration: `${ms(MOTION.fast)} !important`,
			animationTimingFunction: MOTION.out,
		},
		'[data-radix-popper-content-wrapper] > [data-state="closed"]': { animationDuration: `${ms(MOTION.quick)} !important` },
		'[data-radix-popper-content-wrapper] > .origin-\\[--radix-tooltip-content-transform-origin\\]': { '--enter-s': '.98 !important' },
		// The dim behind dialogs and sheets.
		'.fixed.inset-0[data-state="open"]': { animationDuration: '200ms' },
		'.fixed.inset-0[data-state="closed"]': { animationDuration: '150ms' },

		// Switches: the thumb slides with a small overshoot.
		[CALM]: {
			'[role="switch"] > span': { transitionDuration: `${ms(MOTION.medium)} !important`, transitionTimingFunction: `${MOTION.pop} !important` },
			// Buttons dip while pressed. `scale` leaves their own transforms alone.
			// No specificity, so that a button's own transition classes still win.
			':where(button:not([role="switch"], .bot-glass, [class*="active:"]))': { transition: `scale ${ms(MOTION.quick)} ${MOTION.out}` },
			'button:not([role="switch"], .bot-glass, [class*="active:"], :disabled):active': { scale: '.96' },
			// Unfolding sections, where the browser can animate them.
			'details': { interpolateSize: 'allow-keywords' },
			'details::details-content': {
				height: '0',
				overflow: 'clip',
				transition: `height ${ms(MOTION.medium)} ${MOTION.out}, content-visibility ${ms(MOTION.medium)} allow-discrete`,
			},
			'details[open]::details-content': { height: 'auto' },
		},
		[REDUCE]: {
			'[role="switch"] > span': { transition: 'none' },
		},

		// Short notices: rise 24px, leave in 200ms.
		'[data-sonner-toaster] [data-sonner-toast][data-styled="true"]': {
			transition: `transform ${ms(MOTION.slow)} ${MOTION.out}, opacity ${ms(MOTION.slow)}, height ${ms(MOTION.slow)}, box-shadow 200ms !important`,
		},
		'[data-sonner-toaster] [data-sonner-toast][data-removed="true"]': { transitionDuration: '200ms !important' },
		'[data-sonner-toaster] [data-sonner-toast][data-y-position="bottom"][data-mounted="false"]': { '--y': 'translateY(24px) scale(.97) !important' },
		'[data-sonner-toaster] [data-sonner-toast][data-y-position="top"][data-mounted="false"]': { '--y': 'translateY(-24px) scale(.97) !important' },
	})

	addUtilities({
		'.animate-in': {
			...reset('enter'),
			animationName: 'motion-in',
			animationDuration: ms(MOTION.fast),
			animationTimingFunction: MOTION.out,
			[REDUCE]: { animationName: 'motion-fade-in' },
		},
		// A leaving element never catches a click, and holds its last frame until it is removed.
		'.animate-out': {
			...reset('exit'),
			animationName: 'motion-out',
			animationDuration: ms(MOTION.quick),
			animationTimingFunction: MOTION.out,
			animationFillMode: 'forwards',
			pointerEvents: 'none',
			[REDUCE]: { animationName: 'motion-fade-out' },
		},
		'.fill-mode-backwards': { animationFillMode: 'backwards' },
	})
	// Not matchUtilities: a second `duration-*` would make Tailwind drop arbitrary values as ambiguous.
	addUtilities(Object.fromEntries([150, 200, 300, 500].map((n) => [`.duration-${n}`, { animationDuration: ms(n) }])))

	matchUtilities({ 'fade-in': (v) => ({ '--enter-o': v }), 'fade-out': (v) => ({ '--exit-o': v }) }, { values: fade })
	matchUtilities({ 'zoom-in': (v) => ({ '--enter-s': v }), 'zoom-out': (v) => ({ '--exit-s': v }) }, { values: zoom })
	for (const [side, [axis, sign]] of Object.entries(sides)) {
		matchUtilities(
			{
				[`slide-in-from-${side}`]: (v) => slideUtilities('enter', v, axis, sign),
				[`slide-out-to-${side}`]: (v) => slideUtilities('exit', v, axis, sign),
			},
			{ values: slide },
		)
	}
})
