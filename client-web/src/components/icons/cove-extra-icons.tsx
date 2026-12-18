import * as React from 'react';
import type { CoveIconProps } from '@cove-suite/icons';

/** `iconStyle` selects the kit's doodle set; these local icons have one style, so it must not reach the DOM. */
function omitIconStyle<T extends { iconStyle?: unknown }>(props: T): Omit<T, 'iconStyle'> {
	const copy = { ...props };
	delete copy.iconStyle;
	return copy;
}

/**
 * Icons the kit (@cove-suite/icons) does not have yet, drawn in the same 24-unit stroke style as its standard set.
 * They keep the kit's component API (`size`, `color`, `title`, `strokeWidth`, `className`), so moving each one
 * into the kit later is a one-line import change. See the backlog gap about moving them.
 */
function createLocalIcon(name: string, shapes: React.ReactNode): React.ForwardRefExoticComponent<CoveIconProps & React.RefAttributes<SVGSVGElement>> {
	const Icon = React.forwardRef<SVGSVGElement, CoveIconProps>(function LocalIcon(
		{ size = 24, color = 'currentColor', title, strokeWidth = 2, absoluteStrokeWidth, ...rest },
		ref,
	) {
		const sw = absoluteStrokeWidth ? (Number(strokeWidth) * 24) / Number(size) : strokeWidth;
		return (
			<svg
				ref={ref}
				xmlns="http://www.w3.org/2000/svg"
				width={size}
				height={size}
				viewBox="0 0 24 24"
				fill="none"
				stroke={color}
				strokeWidth={sw}
				strokeLinecap="round"
				strokeLinejoin="round"
				role={title ? 'img' : undefined}
				aria-hidden={title ? undefined : true}
				{...omitIconStyle(rest)}
			>
				{title ? <title>{title}</title> : null}
				{shapes}
			</svg>
		);
	});
	Icon.displayName = name;
	return Icon;
}

/** Braces with a slash: code. */
export const IconCode = createLocalIcon('IconCode', <path d="M8.4 6.2 3.4 12l5 5.8M15.6 6.2l5 5.8-5 5.8M13.4 4.6l-2.8 14.8" />);

/** Map pin. */
export const IconMapPin = createLocalIcon(
	'IconMapPin',
	<>
		<path d="M12 21.2c-.4 0-6.6-6.4-6.6-11.3A6.6 6.6 0 0 1 12 3.3a6.6 6.6 0 0 1 6.7 6.6c0 4.9-6.3 11.3-6.7 11.3z" />
		<circle cx="12" cy="9.9" r="2.4" />
	</>,
);

/** Crosshair: use my current position. */
export const IconLocate = createLocalIcon(
	'IconLocate',
	<>
		<circle cx="12" cy="12" r="6.6" />
		<circle cx="12" cy="12" r="2" fill="currentColor" />
		<path d="M12 2.6v2.8M12 18.6v2.8M2.6 12h2.8M18.6 12h2.8" />
	</>,
);

/** Navigation arrow: live position. */
export const IconNavigation = createLocalIcon('IconNavigation', <path d="M3.6 11.2 20.4 3.6l-7.6 16.8-1.8-7z" />);

/** Contact card. */
export const IconContact = createLocalIcon(
	'IconContact',
	<>
		<rect x="3" y="4.6" width="18" height="14.8" rx="2.6" />
		<circle cx="8.8" cy="10.6" r="2.1" />
		<path d="M5.6 16.4c.6-1.8 1.8-2.7 3.2-2.7s2.6.9 3.2 2.7M14.6 9.6h3.4M14.6 13h2.6" />
	</>,
);

/** Sigma: maths. */
export const IconSigma = createLocalIcon('IconSigma', <path d="M17.6 5.2H6.4l6 6.8-6 6.8h11.2" />);

/** Life buoy: SOS. */
export const IconLifeBuoy = createLocalIcon(
	'IconLifeBuoy',
	<>
		<circle cx="12" cy="12" r="8.8" />
		<circle cx="12" cy="12" r="3.8" />
		<path d="m5.8 5.8 3.5 3.5M14.7 14.7l3.5 3.5M18.2 5.8l-3.5 3.5M9.3 14.7l-3.5 3.5" />
	</>,
);
