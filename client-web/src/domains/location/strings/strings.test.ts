import { describe, expect, it } from 'vitest';

import ar from './ar.json';
import en from './en.json';
import fa from './fa.json';
import ru from './ru.json';
import tr from './tr.json';

function keys(obj: Record<string, unknown>, prefix = ''): string[] {
	return Object.entries(obj).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`]));
}

describe('location strings', () => {
	const base = keys(en).sort();
	it.each([
		['fa', fa],
		['ar', ar],
		['ru', ru],
		['tr', tr],
	])('%s has the same keys as English', (_name, file) => {
		expect(keys(file).sort()).toEqual(base);
	});
});
