import { useMemo } from 'react';
import qrcode from 'qrcode-generator';

// The plate stays white and the ink dark in both themes: many apps cannot read a light code on a dark background.
// guardrail-allow hexOrRgbLiteral: a QR code must stay dark on white in every theme, or phones cannot read it.
const PLATE = '#FFFFFF';
const INK = '#16263B';
const BLUE = '#2E5E8C';
/** Side, in modules, of the middle square left empty for the Cove mark. */
const LOGO_MODULES = 9;
const QUIET = 2.5;

/** Joined, rounded modules, round finder eyes and the Cove mark in the middle. */
function draw(value: string) {
	const qr = qrcode(0, 'Q');
	qr.addData(value);
	qr.make();
	const n = qr.getModuleCount();
	const hole = (n - LOGO_MODULES) / 2;
	const eyes: [number, number][] = [
		[0, 0],
		[n - 7, 0],
		[0, n - 7],
	];
	const inHole = (x: number, y: number) => x >= hole && x < hole + LOGO_MODULES && y >= hole && y < hole + LOGO_MODULES;
	const inEye = (x: number, y: number) => eyes.some(([ex, ey]) => x >= ex && x < ex + 7 && y >= ey && y < ey + 7);
	const dark = (x: number, y: number) =>
		x >= 0 && y >= 0 && x < n && y < n && qr.isDark(y, x) && !inHole(x, y) && !inEye(x, y);

	let path = '';
	for (let y = 0; y < n; y++) {
		for (let x = 0; x < n; x++) {
			if (!dark(x, y)) continue;
			const top = dark(x, y - 1);
			const bottom = dark(x, y + 1);
			const left = dark(x - 1, y);
			const right = dark(x + 1, y);
			const tl = !top && !left ? 0.5 : 0;
			const tr = !top && !right ? 0.5 : 0;
			const br = !bottom && !right ? 0.5 : 0;
			const bl = !bottom && !left ? 0.5 : 0;
			path += `M${x + tl} ${y}H${x + 1 - tr}a${tr} ${tr} 0 0 1 ${tr} ${tr}V${y + 1 - br}a${br} ${br} 0 0 1 ${-br} ${br}H${x + bl}a${bl} ${bl} 0 0 1 ${-bl} ${-bl}V${y + tl}a${tl} ${tl} 0 0 1 ${tl} ${-tl}z`;
		}
	}
	return { n, path, eyes, hole };
}

export default function QrCode({ value, label, size = 176 }: { value: string; label: string; size?: number }) {
	const { n, path, eyes, hole } = useMemo(() => draw(value), [value]);
	return (
		<svg
			role="img"
			aria-label={label}
			viewBox={`${-QUIET} ${-QUIET} ${n + 2 * QUIET} ${n + 2 * QUIET}`}
			width={size}
			height={size}
			className="block shrink-0"
			style={{ background: PLATE, borderRadius: Math.round(size * 0.075) }}
		>
			<path d={path} fill={INK} data-testid="qr-modules" />
			{eyes.map(([x, y]) => (
				<g key={`${x}-${y}`}>
					<rect x={x + 0.5} y={y + 0.5} width="6" height="6" rx="1.9" fill="none" stroke={INK} />
					<rect x={x + 2} y={y + 2} width="3" height="3" rx="1" fill={BLUE} />
				</g>
			))}
			<g data-testid="qr-logo" transform={`translate(${hole + 0.6} ${hole + 0.6}) scale(${(LOGO_MODULES - 1.2) / 64})`}>
				<path d="M22 6H42C54 6 60 12 60 22V32C60 43 54 49 42 49H30L16 59V48.5C9 46 4 40 4 32V22C4 12 10 6 22 6z" fill={BLUE} />
				<g fill="none" stroke={PLATE} strokeWidth="4" strokeLinecap="round">
					<path d="M16 23q4-5 8 0t8 0t8 0t8 0" />
					<path d="M21 33q2.75-4 5.5 0t5.5 0t5.5 0t5.5 0" />
				</g>
			</g>
		</svg>
	);
}
