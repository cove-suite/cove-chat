import { afterEach, describe, expect, it, vi } from 'vitest';

import { installWay } from './pwa';

const prompt = {} as Parameters<typeof installWay>[0];
const browser = (userAgent: string, maxTouchPoints = 0, standalone = false) => vi.stubGlobal('navigator', { userAgent, maxTouchPoints, standalone });

describe('installWay', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('asks the browser when it offered to install', () => {
		browser('Mozilla/5.0 (Windows NT 10.0) Chrome/140');
		expect(installWay(prompt)).toBe('ask');
		expect(installWay(null)).toBeNull();
	});

	it('explains the Share menu on iPhone and iPad, not on a Mac', () => {
		browser('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)', 5);
		expect(installWay(null)).toBe('share');
		browser('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5);
		expect(installWay(null)).toBe('share');
		browser('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)');
		expect(installWay(null)).toBeNull();
	});

	it('offers nothing in the installed app', () => {
		browser('Mozilla/5.0 (iPhone)', 5, true);
		expect(installWay(prompt)).toBeNull();
	});
});
