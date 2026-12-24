import { forwardRef, useId } from 'react';
import type { CoveIconProps } from '@cove-suite/icons';

/** The upright pushpin every pin icon is drawn from. */
const PIN = 'M9 3.75h6M10 3.75v5.1c0 .5-.2.95-.56 1.3L7.3 12.2c-.5.48-.8 1.1-.8 1.8v.75h11V14c0-.7-.3-1.32-.8-1.8l-2.14-2.05c-.36-.35-.56-.8-.56-1.3v-5.1M12 14.75v5.5';

// Takes the same props as the @cove-suite/icons components; the icon pack has no such pins.
const PinSvg = forwardRef<SVGSVGElement, CoveIconProps>(function PinSvg(
	{ size = 24, color, title, strokeWidth = 1.7, absoluteStrokeWidth, weight, iconStyle, children, ...rest },
	ref,
) {
	// One style only: the pack's style switches are accepted and not passed on to the DOM.
	void weight;
	void iconStyle;
	const labelled = title != null || rest['aria-label'] != null || rest['aria-labelledby'] != null;
	return (
		<svg
			ref={ref}
			xmlns="http://www.w3.org/2000/svg"
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke={color ?? 'currentColor'}
			strokeWidth={absoluteStrokeWidth ? (Number(strokeWidth) * 24) / Number(size) : strokeWidth}
			strokeLinecap="round"
			strokeLinejoin="round"
			focusable="false"
			aria-hidden={labelled ? undefined : true}
			role={labelled ? 'img' : undefined}
			{...rest}
		>
			{title != null && <title>{title}</title>}
			{children}
		</svg>
	);
});

export const IconPin = forwardRef<SVGSVGElement, CoveIconProps>(function IconPin(props, ref) {
	return (
		<PinSvg ref={ref} {...props}>
			<path d={PIN} />
		</PinSvg>
	);
});

export const IconPinOff = forwardRef<SVGSVGElement, CoveIconProps>(function IconPinOff(props, ref) {
	const mask = useId();
	return (
		<PinSvg ref={ref} {...props}>
			{/* Cuts a gap in the pin beside the slash. */}
			<mask id={mask}>
				<rect width="24" height="24" fill="#fff" stroke="none" />
				<path d="M5.6 3.4L21.6 19.4" stroke="#000" strokeWidth="2.6" />
			</mask>
			<path mask={`url(#${mask})`} d={PIN} />
			<path d="M4 4L20 20" />
		</PinSvg>
	);
});

/** A pin beside three lines: the list of pinned messages. Mirrored in right-to-left, like the pack's list icons. */
export const IconPinList = forwardRef<SVGSVGElement, CoveIconProps>(function IconPinList({ style, ...props }, ref) {
	return (
		<PinSvg ref={ref} style={{ transform: 'scaleX(var(--cove-dir, 1))', ...style }} {...props}>
			<g transform="translate(-3.2 -.6) scale(.82)">
				<path d={PIN} />
			</g>
			<path d="M15.5 7H21M15.5 12H21M15.5 17H21" />
		</PinSvg>
	);
});
