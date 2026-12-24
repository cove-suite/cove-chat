import { render, screen } from '@testing-library/react';
import qrcode from 'qrcode-generator';
import { describe, expect, it } from 'vitest';

import QrCode from './qr-code';

const URI = 'otpauth://totp/Cove:sara?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Cove';

describe('QrCode', () => {
	it('draws every data module of a level Q code, leaving the eyes and the logo square to their own shapes', () => {
		const qr = qrcode(0, 'Q');
		qr.addData(URI);
		qr.make();
		const n = qr.getModuleCount();
		render(<QrCode value={URI} label="Scan me" />);
		const svg = screen.getByRole('img', { name: 'Scan me' });
		expect(svg).toHaveAttribute('viewBox', `-2.5 -2.5 ${n + 5} ${n + 5}`);
		expect(svg.style.background).toBe('rgb(255, 255, 255)');

		const hole = (n - 9) / 2;
		const inHole = (x: number, y: number) => x >= hole && x < hole + 9 && y >= hole && y < hole + 9;
		const inEye = (x: number, y: number) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
		const expected: string[] = [];
		for (let y = 0; y < n; y++) {
			for (let x = 0; x < n; x++) if (qr.isDark(y, x) && !inHole(x, y) && !inEye(x, y)) expected.push(`${x},${y}`);
		}
		const path = screen.getByTestId('qr-modules').getAttribute('d') as string;
		const drawn = [...path.matchAll(/M([\d.]+) (\d+)H/g)].map((m) => `${Math.floor(Number(m[1]))},${m[2]}`);
		expect(drawn).toEqual(expected);
		expect(screen.getByTestId('qr-logo')).toHaveAttribute('transform', expect.stringContaining(`translate(${hole + 0.6} ${hole + 0.6})`));
		// Level Q restores a quarter of the code; the square has to stay far below that.
		expect(81 / (n * n)).toBeLessThan(0.1);
	});
});
