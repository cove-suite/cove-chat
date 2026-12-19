import { describe, expect, it } from 'vitest';

import ar from './ar.json';
import en from './en.json';
import fa from './fa.json';
import ru from './ru.json';
import tr from './tr.json';

function keys(obj: Record<string, unknown>, prefix = ''): string[] {
	return Object.entries(obj).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`]));
}

/** Plural forms differ per language (ru has few/many, ar has six), so compare the keys without the plural suffix. */
const plain = (list: string[]) => [...new Set(list.map((k) => k.replace(/_(zero|one|two|few|many|other)$/, '')))].sort();

describe('sos strings', () => {
	const base = plain(keys(en));
	it.each([
		['fa', fa],
		['ar', ar],
		['ru', ru],
		['tr', tr],
	])('%s has the same keys as English', (_name, file) => {
		expect(plain(keys(file))).toEqual(base);
	});
});
