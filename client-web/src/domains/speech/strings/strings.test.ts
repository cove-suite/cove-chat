import { describe, expect, it } from 'vitest';

import ar from './ar.json';
import en from './en.json';
import fa from './fa.json';
import ru from './ru.json';
import tr from './tr.json';

function entries(obj: Record<string, unknown>, prefix = ''): [string, string][] {
	return Object.entries(obj).flatMap(([k, v]) =>
		v && typeof v === 'object' ? entries(v as Record<string, unknown>, `${prefix}${k}.`) : [[`${prefix}${k}`, String(v)] as [string, string]],
	);
}
const shape = (file: Record<string, unknown>) => entries(file).map(([k, v]) => `${k} ${(v.match(/{{\w+}}/g) ?? []).sort().join()}`).sort();

describe('speech strings', () => {
	it.each([
		['fa', fa],
		['ar', ar],
		['ru', ru],
		['tr', tr],
	])('%s has the keys and values of English, without em dashes', (_name, file) => {
		expect(shape(file)).toEqual(shape(en));
		expect(JSON.stringify(file)).not.toContain('—');
	});
});
