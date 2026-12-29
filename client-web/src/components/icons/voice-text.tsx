import { forwardRef } from 'react';
import type { CoveIconProps } from '@cove-suite/icons';

// Speech to text: an arrow into a letter. The icon pack has none; the letter does not mirror.
export const IconVoiceText = forwardRef<SVGSVGElement, CoveIconProps>(function IconVoiceText(
	{ size = 24, color, strokeWidth = 1.7, ...rest },
	ref,
) {
	const { weight, iconStyle, absoluteStrokeWidth, title, children, ...svg } = rest;
	void [weight, iconStyle, absoluteStrokeWidth, title, children];
	return (
		<svg
			ref={ref}
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke={color ?? 'currentColor'}
			strokeWidth={strokeWidth}
			strokeLinecap="round"
			strokeLinejoin="round"
			focusable="false"
			aria-hidden="true"
			{...svg}
		>
			<path d="M3 12h7M7 8.5l3.5 3.5L7 15.5" />
			<path d="m13 18 4-11 4 11M14.4 14.5h5.2" />
		</svg>
	);
});
